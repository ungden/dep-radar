"use client"

import { useNow } from "@/lib/clock"

import { isSpa, listingLocationOpen } from "@/lib/launch"
import { SPA, bedsLeftLabel, spaDirectionsLink } from "@/lib/spa"

import * as React from "react"
import { Suspense } from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { CalendarX2, Car, Check, CheckCircle2, Clock, CreditCard, HandCoins, Home, Info, Link2, MapPin, Phone, Store, Zap } from "lucide-react"
import { WardSelect } from "@/components/ward-select"
import { AddressPicker, defaultAddressId } from "@/components/address-picker"
import { ConductNote } from "@/components/conduct"
import { needsConductNote } from "@/lib/conduct"
import { PriceBreakdown } from "@/components/price-breakdown"
import { VerifiedMark } from "@/components/trust"
import { Avatar, BottomBar, Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, inputClass, PageSkeleton } from "@/components/ui"
import { getTemplate, getVariant, getVertical, perUnitSuffix, verticalOf, serviceQuantity, serviceDuration } from "@/lib/catalog"
import { cartDefaultQuantity, cartItems, cartLineKey, cartMinutes, cartOrder, cartProblem, toggleCartLine, type CartLine } from "@/lib/service-cart"
import { appointmentAt } from "@/lib/appointments"
import type { MarketplaceStep } from "@/lib/growth"
import { cartQuote, noteMarketplaceStep } from "@/lib/api/actions"
import { actions } from "@/lib/client-actions"
import { formatPhone } from "@/lib/auth/phone"
import { CITIES, districtsOf, travelDistanceKm } from "@/lib/geo"
import { POLICY, buildQuote, isUrgent } from "@/lib/pricing"
import { bookableServicesOf, getPro, homeAvailability, priceOf, proView, servicesOf, useApp } from "@/lib/store"
import { ComboSuggestions } from "@/components/combo"
import type { CustomerAddress, PaymentMethod, PriceQuote, UsageScope } from "@/lib/types"
import {
  addDays,
  addMinutes,
  cn,
  formatDateLong,
  formatDuration,
  formatPrice,
  formatResponseTime,
  ratingText,
  localDate,
  localTime,
  parseISODate,
  toTimestamptz,
  todayISO,
  weekdayShort,
} from "@/lib/utils"
import { uploadImage } from "@/lib/uploads"

const STEPS = ["Dịch vụ", "Nơi & giờ", "Xác nhận"]

export default function BookPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BookGate />
    </Suspense>
  )
}

function BookGate() {
  const studioBookingOpen = useApp().platform?.studioBookingOpen ?? false

  const { proId } = useParams<{ proId: string }>()
  const state = useApp()
  const params = useSearchParams()
  const requested = getTemplate(params.get("service") ?? "")
  const pro = proView(state, proId)

  if (!pro || !bookableServicesOf(state, proId).length || (requested && !listingLocationOpen(requested, pro, studioBookingOpen))) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader back title="Đặt lịch" />
        <EmptyState title="Artist này chưa nhận đặt lịch" action={<ButtonLink href="/">Về trang khám phá</ButtonLink>} />
      </div>
    )
  }
  return <BookingFlow proId={proId} />
}

/** A date the form can offer: today or one of the next 13 days. */
function bookableDate(raw: string | null, today: string) {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  return raw >= today && raw <= addDays(today, 13) ? raw : null
}

/** "22:00 24/09": the last moment a booking can be cancelled for free. */
function freeCancelUntil(date: string, time: string, now: number) {
  const until = new Date(Date.parse(toTimestamptz(date, time)) - POLICY.freeCancelHours * 3_600_000).toISOString()
  const [, m, d] = localDate(until).split("-")
  return { passed: Date.parse(until) <= now, label: `${localTime(until)} ${d}/${m}` }
}

function BookingFlow({ proId }: { proId: string }) {
  const studioBookingOpen = useApp().platform?.studioBookingOpen ?? false

  const router = useRouter()
  const params = useSearchParams()
  const state = useApp()
  const { session } = state
  const pro = proView(state, proId)!
  const services = bookableServicesOf(state, proId)
  const isOwnProfile = session?.proId === pro.id
  const paused = !pro.acceptingJobs

  const requestedService = services.find((s) => s.templateId === params.get("service"))
  const requestedVariant = params.get("variant")
  const initialService = requestedService ?? services[0]
  const initialVariant =
    params.get("variant") && initialService.prices[params.get("variant")!] !== undefined
      ? params.get("variant")!
      : Object.keys(initialService.prices)[0]

  // "Đặt chung một buổi": this booking joins one the customer already made.
  const partner = state.bookings.find(
    (b) => b.id === params.get("cung") && b.mine && (b.status === "pending" || b.status === "confirmed"),
  )
  const partnerPro = partner ? getPro(state, partner.proId) : undefined

  // A visitor who chose everything before signing in comes back through the
  // login page with the choices in the URL (see resumeUrl below).
  const now = useNow()
  const today = todayISO(now)
  const restoredDate = bookableDate(params.get("date"), today)
  const restoredTime = /^\d{2}:\d{2}$/.test(params.get("time") ?? "") ? params.get("time") : null
  const restoredArea = (() => {
    const c = params.get("city")
    const d = params.get("district")
    return c && d && districtsOf(c).includes(d) ? { city: c, district: d } : null
  })()

  // Everything chosen, starting with the service the customer came from. A link
  // back from signing in carries the whole cart: "template/variant:count,…".
  const [cart, setCart] = React.useState<CartLine[]>(() => {
    if (params.has("cart")) {
      const parts = (params.get("cart") ?? "").split(",")
      if (parts.length > 10) return []
      const restored = parts.flatMap((part) => {
        const [key, count] = part.split(":")
        const [templateId, variantId] = key.split("/")
        const v = templateId && variantId ? getVariant(templateId, variantId) : undefined
        const service = servicesOf(state, proId).find((item) => item.templateId === templateId)
        return v && service?.prices[variantId] != null
          ? [{ templateId, variantId, quantity: serviceQuantity(v, Math.floor(Number(count)) || 1) }] : []
      })
      return restored.length === parts.length && !cartProblem(restored) ? restored : []
    }
    if (params.has("service") && (!requestedService || (requestedVariant && requestedService.prices[requestedVariant] == null))) return []
    const v = getVariant(initialService.templateId, initialVariant)
    return [{ templateId: initialService.templateId, variantId: initialVariant, quantity: v ? serviceQuantity(v, Number(params.get("qty")) || 1) : 1 }]
  })
  const [cartNote, setCartNote] = React.useState<{ templateId: string; text: string } | null>(null)
  const [date, setDate] = React.useState(partner?.date ?? restoredDate ?? addDays(today, isSpa(pro) ? 0 : 1))
  const [pickedTime, setTime] = React.useState<string | null>(partner?.time ?? (restoredDate ? restoredTime : null))
  const [usageScope, setUsageScope] = React.useState<UsageScope>(params.get("usage") === "commercial" ? "commercial" : "personal")
  const [consentRepost, setConsentRepost] = React.useState(params.get("repost") === "1")
  const [linkError, setLinkError] = React.useState<string | null>(null)
  const [pickedAddress, setAddressId] = React.useState<string | null>(null)
  // Signed out there is no saved address yet: a district is enough to estimate
  // the travel fee. The real address is saved after signing in.
  const [area, setArea] = React.useState<{ city: string; district: string }>(restoredArea ?? { city: pro.city, district: "" })
  const [note, setNote] = React.useState("")
  // Reference photos: paths in the private references bucket, with a local preview.
  const [refs, setRefs] = React.useState<{ path: string; preview: string }[]>([])
  const [refBusy, setRefBusy] = React.useState(false)
  const [payment, setPayment] = React.useState<PaymentMethod>("cash")
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [doneId, setDoneId] = React.useState<string | null>(null)
  const spa = isSpa(pro)
  const [atHomePref, setAtHome] = React.useState(!spa && (!studioBookingOpen || params.get("place") !== "studio"))

  const priceOfLine = (line: Pick<CartLine, "templateId" | "variantId">) => priceOf(state, proId, line.templateId, line.variantId)
  const lines = cartOrder(cart.filter((line) => priceOfLine(line) !== null))
  // Nothing chosen still needs a service to talk about; the button waits for a choice.
  const main = lines[0] ?? { templateId: initialService.templateId, variantId: initialVariant, quantity: 1 }
  const { templateId, variantId } = main
  const tpl = getTemplate(templateId)!
  const variant = tpl.variants.find((v) => v.id === variantId)!
  const heads = main.quantity
  const price = lines.reduce((sum, line) => sum + (priceOfLine(line) ?? 0) * line.quantity, 0)
  const durationMin = cartMinutes(lines)
  const items = cartItems(lines)
  const itemsKey = JSON.stringify(items)
  const studioOnly = lines.some((line) => getTemplate(line.templateId)?.studioOnly)
  const canStudio = (studioBookingOpen || spa) && Boolean(pro.studioAddress)
  const atHome = !spa && !studioOnly && (atHomePref || !canStudio)

  const tap = (template: string, variantChoice: string) => {
    const result = toggleCartLine(lines, template, variantChoice)
    if ("problem" in result) return setCartNote({ templateId: template, text: result.problem })
    setCartNote(null)
    setCart(result.lines)
  }
  const setCount = (line: CartLine, quantity: number) =>
    setCart(lines.map((l) => (cartLineKey(l) === cartLineKey(line) ? { ...l, quantity } : l)))
  const addressId = session ? (pickedAddress ?? defaultAddressId(state.addresses)) : null
  const chosen = state.addresses.find((a) => a.id === addressId) ?? null
  const address: CustomerAddress | null = session
    ? chosen && { city: chosen.city, district: chosen.district, detail: chosen.detail }
    : area.district
      ? { city: area.city, district: area.district, detail: "" }
      : null
  const home = homeAvailability(state, proId, templateId, address ?? { city: pro.city, district: pro.district, detail: "" })
  const locationOk = atHome ? home.ok && Boolean(address) : canStudio

  // Back from signing in with everything chosen: straight to the summary,
  // unless the address still has to be saved.
  const [step, setStep] = React.useState(() => (restoredDate && restoredTime && !partner ? (atHome && !address ? 2 : 3) : (lines.length && (requestedService || params.has("cart")) ? 2 : 1)))

  // Each step starts at its top, not where the last one was scrolled to.
  React.useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i))

  // The freelancer's real openings for this day, from their working hours. The
  // answer is tagged with what was asked, so a stale reply is simply ignored
  // rather than having to be cleared from state first. Works signed out too:
  // without an address the server measures from the freelancer's own location.
  const [slotRetry, retrySlots] = React.useReducer((n: number) => n + 1, 0)
  const slotKey = [proId, itemsKey, date, atHome, addressId, slotRetry].join("|")
  const [loaded, setLoaded] = React.useState<{ key: string; list?: { startsAt: string; time: string; freeBeds?: number }[]; error?: string } | null>(null)
  React.useEffect(() => {
    if (!items.length) return
    let live = true
    void (spa
      ? actions.cartSlotBedsFor({ proId, items, date }).then((r) => (r.ok ? { ok: true as const, data: r.data.filter((x) => x.freeBeds > 0) } : r))
      : actions.cartSlotsFor({ proId, items, date, atHome, addressId }))
      .then((result) => { if (live) setLoaded({ key: slotKey, ...(result.ok ? { list: result.data } : { error: result.error }) }) })
      .catch(() => { if (live) setLoaded({ key: slotKey, error: "Không tải được giờ trống. Kiểm tra kết nối và thử lại." }) })
    return () => {
      live = false
    }
  }, [slotKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const slots = loaded?.key === slotKey ? loaded.list ?? null : null
  const slotError = loaded?.key === slotKey ? loaded.error : null

  // A time picked for another day, service or address may no longer be on offer.
  const time = slots && pickedTime && !slots.some((s) => s.time === pickedTime) ? null : pickedTime
  const lostTime = Boolean(slots && pickedTime && !time)

  // The same arithmetic as the server (lib/pricing.ts), shown as it changes.
  const estimate: PriceQuote = buildQuote({
    servicePrice: price,
    atHome,
    distanceKm: atHome && address ? travelDistanceKm(pro.city, pro.district, address.city, address.district) : null,
    urgent: time ? isUrgent(date, time, new Date(now)) : false,
  })
  const [quoteRetry, retryQuote] = React.useReducer((n: number) => n + 1, 0)
  const quoteKey = [slotKey, time, session?.phone, quoteRetry].join("|")
  const [verified, setVerified] = React.useState<{ key: string; quote?: PriceQuote; error?: string } | null>(null)
  const [secondDate, setSecondDate] = React.useState(() => /^\d{4}-\d{2}-\d{2}$/.test(params.get("secondDate") ?? "") ? params.get("secondDate")! : "")
  const [secondTime, setSecondTime] = React.useState(() => /^([01]\d|2[0-3]):[0-5]\d$/.test(params.get("secondTime") ?? "") ? params.get("secondTime")! : "09:00")
  React.useEffect(() => {
    if (!session || !time || !locationOk) return
    let live = true
    void cartQuote({ proId, items, startsAt: toTimestamptz(date, time), atHome, addressId: atHome ? addressId : null })
      .then((result) => { if (live) setVerified({ key: quoteKey, ...(result.ok ? { quote: result.data } : { error: result.error }) }) })
      .catch(() => { if (live) setVerified({ key: quoteKey, error: "Không xác nhận được tổng tiền. Kiểm tra kết nối và thử lại." }) })
    return () => { live = false }
  }, [quoteKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const confirmedQuote = verified?.key === quoteKey ? verified.quote : null
  const quoteError = verified?.key === quoteKey ? verified.error : null
  const quote = confirmedQuote ?? estimate
  const multiple = (variant.sessions ?? 1) > 1
  const ready = Boolean(time) && locationOk
  const canNext = step === 1 ? lines.length > 0 : ready

  const signalId = React.useRef<string | null>(null)
  const signal = React.useCallback((stage: MarketplaceStep) => {
    if (typeof crypto.randomUUID !== "function") return
    signalId.current ??= crypto.randomUUID()
    void noteMarketplaceStep(signalId.current, stage).catch(() => {})
  }, [])
  React.useEffect(() => { signal("opened") }, [signal])
  React.useEffect(() => { if (pickedTime) signal("slot_chosen"); if (step === 3) signal("confirmation") }, [pickedTime, step, signal])

  // Everything chosen so far, so signing in does not start the booking over.
  const resumeUrl = () => {
    const q = new URLSearchParams({ service: templateId, variant: variantId, date })
    if (time) q.set("time", time)
    q.set("cart", lines.map((line) => `${cartLineKey(line)}:${line.quantity}`).join(","))
    if (params.get("work")) q.set("work", params.get("work")!)
    if (!atHome) q.set("place", "studio")
    if (atHome && area.district) {
      q.set("city", area.city)
      q.set("district", area.district)
    }
    if (usageScope === "commercial") q.set("usage", "commercial")
    if (consentRepost) q.set("repost", "1")
    if (multiple && secondDate) { q.set("secondDate", secondDate); q.set("secondTime", secondTime) }
    return `/book/${proId}?${q}`
  }

  const submitting = React.useRef(false)
  const retry = React.useRef<{ fingerprint: string; id: string } | null>(null)
  const submit = async () => {
    if (submitting.current) return
    setError(null)
    if (!session) {
      signal("login")
      router.push(`/login?next=${encodeURIComponent(resumeUrl())}`)
      return
    }
    if (!confirmedQuote) return setError(verified?.error ?? "Đang xác nhận tổng tiền. Thử lại sau.")
    if (multiple && (!appointmentAt(secondDate, secondTime) || Date.parse(appointmentAt(secondDate, secondTime)!) <= Date.parse(toTimestamptz(date, time!)))) return setError("Chọn ngày, giờ hợp lệ cho buổi thứ hai sau buổi đầu.")
    submitting.current = true
    setBusy(true)
    const payload = {
      proId,
      items,
      date,
      time: time!,
      atHome,
      addressId: atHome ? addressId : null,
      note: note.trim(),
      paymentMethod: payment,
      expectedTotal: confirmedQuote.total,
      sessions: multiple ? [toTimestamptz(secondDate, secondTime)] : [],
    }
    try {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)))
    const fingerprint = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("")
    const key = "dep360_booking_" + fingerprint
    let operationId = retry.current?.fingerprint === fingerprint ? retry.current.id : undefined
    try { operationId ??= sessionStorage.getItem(key) ?? undefined } catch { /* private browser */ }
    operationId ??= crypto.randomUUID()
    retry.current = { fingerprint, id: operationId }
    try { sessionStorage.setItem(key, operationId) } catch { /* use the in-memory retry */ }
    const res = await actions.createCartBooking({ ...payload, operationId })
    if ("id" in res) {
      try { sessionStorage.removeItem(key) } catch { /* private browser */ }
    }
    if ("error" in res) {
      signal("failed")
      setBusy(false)
      setError(res.error)
      return
    }
    signal("created")
    // The booking exists either way; these only add to it, so a failure is
    // reported on the confirmation screen rather than undoing the booking.
    if (refs.length) {
      const sent = await actions.setBookingReferences(res.id, refs.map((r) => r.path))
      if (sent.error) setLinkError(`Đã đặt lịch, nhưng chưa gửi được ảnh mẫu: ${sent.error}`)
    }
    if (usageScope !== "personal" || consentRepost) {
      const terms = await actions.setBookingTerms(res.id, usageScope, consentRepost)
      if (terms.error) setLinkError(terms.error)
    }
    if (partner) {
      const linked = await actions.linkBookings([partner.id, res.id])
      if ("error" in linked) setLinkError(`Đã đặt lịch, nhưng chưa ghép được vào buổi chung: ${linked.error}`)
    }
    setBusy(false)
    setDoneId(res.id)
    } catch {
      signal("failed")
      setError("Không gửi được lịch. Kiểm tra kết nối và thử lại.")
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const trade = verticalOf(tpl.category)
  const person = getVertical(trade).person
  const responseTime = formatResponseTime(pro.stats.responseMinutes)
  const placeLabelText = tpl.onLocation ? "Địa điểm bạn chọn" : "Làm tại nhà"
  const variantText = lines.length > 1 ? `${variant.label} + ${lines.length - 1} món` : heads > 1 && variant.perPerson ? `${variant.label} × ${heads} ${variant.unit ?? "người"}` : variant.label

  if (doneId) {
    return (
      <div className="mx-auto flex min-h-[80dvh] max-w-md flex-col items-center justify-center text-center">
        <span className="flex size-20 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 className="size-10" />
        </span>
        <h1 className="mt-5 text-[28px] font-bold tracking-tight">{spa ? SPA.sent : "Đã gửi yêu cầu đặt lịch"}</h1>
        <p className="mt-2 text-body text-ink-soft">
          {pro.name} xem lịch {time} · {formatDateLong(date)} và bấm nhận trong app
          {responseTime ? `, thường trong ${responseTime}` : ""}. Nhận rồi thì hai bên nhắn tin, gọi được cho nhau trong lịch hẹn.
          Hạn nhận ghi trong lịch hẹn; quá hạn, lịch tự huỷ{payment === "online" ? " và tiền được hoàn 100%" : ", bạn không mất gì"}.
        </p>
        {linkError && <p className="mt-4 rounded-xl bg-warning-soft px-3.5 py-2.5 text-body text-warning">{linkError}</p>}
        {!partner && <ComboSuggestions bookingId={doneId} templateId={templateId} city={pro.city} className="mt-8 w-full text-left" />}
        <div className="mt-8 grid w-full gap-2">
          <ButtonLink href={`/bookings/${doneId}`} size="lg">
            Xem lịch hẹn
          </ButtonLink>
          {spa && pro.studioAddress ? (
            <ButtonLink href={spaDirectionsLink(pro)} variant="soft" target="_blank" rel="noreferrer">
              Chỉ đường đến spa
            </ButtonLink>
          ) : null}
          <ButtonLink href="/" variant="ghost">
            Về trang khám phá
          </ButtonLink>
        </div>
      </div>
    )
  }

  const cancel = time ? freeCancelUntil(date, time, now) : null

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={step === 3 ? "Xác nhận đặt lịch" : "Đặt lịch"} back onBack={step > 1 ? () => setStep((s) => s - 1) : undefined} />

      {step === 1 && !cart.length && (params.has("cart") || params.has("service")) &&
        <p role="status" className="my-3 rounded-md bg-accent-soft p-3 text-meta">Gói trước đó không còn khả dụng. Bạn có thể chọn gói khác bên dưới.</p>}
      <Stepper step={step} onJump={(s) => s < step && setStep(s)} />

      <Card className="mb-4 flex items-center gap-3 p-3">
        <Avatar name={pro.name} tone={pro.tone} src={pro.avatar} size={44} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-body font-semibold">
            {pro.name} <VerifiedMark pro={pro} />
          </p>
          <p className="text-meta text-ink-soft">
            {pro.rating.count ? `${ratingText(pro.rating)} · ` : ""}
            {pro.stats.completedJobs > 0 ? `${pro.stats.completedJobs} lịch đã làm` : "Mới trên 360đẹp"}
          </p>
        </div>
      </Card>

      {partner && (
        <p className="mb-4 flex gap-2.5 rounded-[var(--radius-lg)] bg-subtle px-4 py-3 text-body">
          <Link2 className="mt-0.5 size-4 shrink-0" />
          <span>
            <b>Đặt chung buổi</b> với {partner.serviceName.toLowerCase()} của {partnerPro?.name ?? partner.proName}, {partner.time} ·{" "}
            {formatDateLong(partner.date)}. Chọn giờ bắt đầu cách giờ đó không quá 60 phút để hai lịch được ghép.
          </span>
        </p>
      )}

      {(isOwnProfile || paused) && (
        <p className="mb-4 rounded-xl bg-warning-soft px-3.5 py-2.5 text-meta text-warning">
          {isOwnProfile
            ? "Bạn đang xem dịch vụ của chính mình ở chế độ đối tác. Chuyển sang chế độ đặt lịch để thử luồng khách hàng."
            : `${pro.name} đang tạm nghỉ nhận lịch mới. Bạn có thể đăng yêu cầu để Artist khác nhận việc.`}
        </p>
      )}

      {step === 1 && (
        <section>
          <h2 className="font-semibold">Chọn các món bạn muốn làm</h2>
          <p className="mt-0.5 mb-3 text-meta text-ink-soft">Một lịch, một Artist, làm liền nhau. {pro.name} nhận lịch là nhận cả giỏ.</p>
          <ul className="space-y-4">
            {[...services, ...servicesOf(state, proId).filter((s) => getTemplate(s.templateId)?.addon && lines.some((line) => getTemplate(line.templateId)?.category === getTemplate(s.templateId)?.category))].map((s) => {
              const t = getTemplate(s.templateId)!
              const offered = t.variants.filter((v) => s.prices[v.id] !== undefined)
              return (
                <li key={s.id}>
                  <p className="mb-1.5 font-medium">{t.name}</p>
                  <ul className="space-y-2">
                    {offered.map((v) => {
                      const line = lines.find((l) => l.templateId === t.id && l.variantId === v.id)
                      const count = line?.quantity ?? cartDefaultQuantity(t.id, v.id)
                      const unit = v.unit ?? "người"
                      return (
                        <li key={v.id}>
                          <button
                            type="button"
                            aria-pressed={Boolean(line)}
                            onClick={() => tap(t.id, v.id)}
                            className={cn("flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-body", line ? "border-accent bg-accent-soft" : "border-line bg-surface")}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">{v.label}</span>
                              <span className="block text-label text-muted">{line ? "Đã thêm · " : ""}{formatDuration(serviceDuration(v, count))}</span>
                            </span>
                            <span className="font-semibold tabular-nums">{formatPrice(s.prices[v.id])}{perUnitSuffix(v)}</span>
                            <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", line ? "border-accent bg-accent text-white" : "border-line-strong")}>
                              {line && <Check className="size-3.5" />}
                            </span>
                          </button>
                          {line && v.perPerson && (
                            <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-canvas px-3 py-2">
                              <span className="flex-1 text-meta">Số {unit}</span>
                              <button type="button" aria-label={`Bớt 1 ${unit}`} disabled={line.quantity <= (v.minQuantity ?? 1)} onClick={() => setCount(line, line.quantity - 1)} className="inline-flex size-11 items-center justify-center rounded-full border border-line-strong bg-surface text-lead disabled:opacity-40">−</button>
                              <span className="w-6 text-center font-semibold tabular-nums">{line.quantity}</span>
                              <button type="button" aria-label={`Thêm 1 ${unit}`} disabled={line.quantity >= (v.maxQuantity ?? 1)} onClick={() => setCount(line, line.quantity + 1)} className="inline-flex size-11 items-center justify-center rounded-full border border-line-strong bg-surface text-lead disabled:opacity-40">+</button>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  {cartNote?.templateId === t.id && <p role="alert" className="mt-1.5 text-meta text-danger">{cartNote.text}</p>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {step === 2 && (
        <>
          <ServiceSummary name={tpl.name} variant={variantText} price={price} duration={durationMin} />

          {/* The place is chosen here, once: it decides the travel fee and which
              hours are free, so it comes before the time. */}
          <section className="mt-6 rounded-2xl bg-surface p-4 shadow-[var(--shadow-soft)]">
            <h2 className="mb-3 font-semibold">Làm ở đâu?</h2>
            {spa ? (
              <div className="flex items-start justify-between gap-3">
                <p className="text-body">
                  <span className="flex items-center gap-1.5 font-semibold"><Store className="size-4" /> Tại {pro.name}</span>
                  <span className="text-ink-soft">{pro.studioAddress}, {pro.district}</span>
                </p>
                <a href={spaDirectionsLink(pro)} target="_blank" rel="noreferrer" className="inline-flex h-10 shrink-0 items-center rounded-full bg-accent-soft px-4 text-meta font-bold text-accent-dark">Chỉ đường</a>
              </div>
            ) : null}
            <div className={cn("grid gap-2", spa && "hidden", studioBookingOpen && "grid-cols-2")}>
              <PlaceOption
                active={atHome}
                disabled={studioOnly || !pro.homeService}
                onClick={() => {
                  setAtHome(true)
                  setTime(null)
                }}
                icon={tpl.onLocation ? <MapPin className="size-4" /> : <Home className="size-4" />}
              >
                {placeLabelText}
              </PlaceOption>
              {studioBookingOpen && <PlaceOption
                active={!atHome && canStudio}
                disabled={!canStudio}
                onClick={() => {
                  setAtHome(false)
                  setTime(null)
                }}
                icon={<Store className="size-4" />}
              >
                Tại studio
              </PlaceOption>}
            </div>
            {atHome && session && (
              <div className="mt-3">
                <AddressPicker
                  value={addressId}
                  onChange={(id) => {
                    setAddressId(id)
                    setTime(null)
                  }}
                  city={restoredArea?.city ?? pro.city}
                  district={restoredArea?.district ?? pro.district}
                />
              </div>
            )}
            {atHome && !session && (
              <AreaPicker
                value={area}
                onChange={(next) => {
                  setArea(next)
                  setTime(null)
                }}
              />
            )}
            {studioOnly && <p className="mt-2 text-label text-ink-soft">Có món chỉ thực hiện tại studio.</p>}
            {atHome && address && !home.ok && (
              <p className="mt-2 text-label text-warning">
                {home.reason}
                {canStudio ? " Bạn có thể đến studio." : ""}
              </p>
            )}
            {atHome && address && home.ok && quote.distanceKm !== null && (
              <p className="mt-2 flex items-center gap-1.5 text-label text-ink-soft">
                <Car className="size-3.5" />
                Khoảng {quote.distanceKm.toLocaleString("vi-VN")} km từ {pro.district}.
                {quote.travelFee === 0 ? " Miễn phí di chuyển." : ` Phí di chuyển ${formatPrice(quote.travelFee)}.`}
              </p>
            )}
            {!atHome && canStudio && !spa && <p className="mt-2 text-label text-ink-soft">Studio: {pro.studioAddress}</p>}
            {spa && <p className="mt-3 text-label text-ink-soft">{SPA.arrive} {SPA.payAtSpa}.</p>}
          </section>

          <section className="mt-6">
            <h2 className="mb-3 flex items-baseline justify-between font-semibold">
              Chọn ngày
              <span className="text-label font-normal text-muted">Tháng {parseISODate(date).getUTCMonth() + 1}</span>
            </h2>
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
              {days.map((d) => {
                const active = d === date
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setDate(d)
                      setTime(null)
                    }}
                    className={cn(
                      "flex w-12 shrink-0 flex-col items-center gap-1.5 rounded-xl border py-2.5 text-body transition-colors",
                      active ? "border-accent bg-accent-soft text-accent-dark" : "border-line-strong bg-surface text-ink hover:border-ink",
                    )}
                  >
                    <span className="text-label text-muted">{d === today ? "Nay" : weekdayShort(d)}</span>
                    <span className={cn("font-medium", active && "font-semibold")}>{parseISODate(d).getUTCDate()}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="mt-6">
            <h2 className="mb-3 font-semibold">Chọn khung giờ</h2>
            {lostTime && (
              <p role="status" className="mb-3 rounded-xl bg-warning-soft px-3.5 py-2.5 text-meta text-warning">
                {pickedTime} không còn trống với lựa chọn này. Chọn giờ khác nhé.
              </p>
            )}
            {slotError ? (
              <div role="alert" className="rounded-xl bg-danger-soft p-4 text-body text-danger"><p>{slotError}</p><Button variant="outline" className="mt-3" onClick={retrySlots}>Thử tải lại giờ trống</Button></div>
            ) : slots === null ? (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {Array.from({ length: 10 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 rounded-xl" />
                ))}
              </div>
            ) : slots.length === 0 ? (
              <p className="rounded-xl bg-canvas px-3.5 py-3 text-meta text-ink-soft">
                {pro.name} không nhận khách hoặc đã kín lịch ngày này. Chọn ngày khác nhé.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {slots.map((slot) => {
                  const urgent = isUrgent(date, slot.time, new Date(now))
                  const active = slot.time === time
                  return (
                    <button
                      key={slot.startsAt}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTime(slot.time)}
                      className={cn(
                        "relative h-12 rounded-xl border text-body transition-colors",
                        active
                          ? "border-accent bg-accent font-semibold text-white"
                          : "border-line-strong bg-surface text-ink hover:border-ink",
                      )}
                    >
                      {slot.time}
                      {spa && (pro.beds ?? 1) > 1 && slot.freeBeds ? (
                        <span className={cn("block text-[12px] leading-[14px]", active ? "text-white/80" : "text-muted")}>{bedsLeftLabel(slot.freeBeds)}</span>
                      ) : null}
                      {urgent && (
                        <span className="absolute -right-1 -top-2.5 inline-flex items-center gap-0.5 rounded-full bg-warning px-1.5 text-label font-semibold leading-[18px] text-white">
                          <Zap className="size-3" aria-hidden />
                          Gấp
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
            <p className="mt-3 text-label text-muted">
              Chỉ hiện khung giờ {pro.name} còn trống, đã tính cả thời lượng dịch vụ và thời gian di chuyển giữa hai
              khách. Cần đặt trước ít nhất {POLICY.minLeadMinutes} phút. Khung giờ bắt đầu trong vòng{" "}
              {POLICY.urgentWithinHours} giờ tính phí đặt gấp {formatPrice(POLICY.urgentFee)} để {person} đặt xe tới
              kịp.
            </p>
          </section>
        </>
      )}

      {/* Step 3 never disappears: if the time or the place stopped being valid
          (someone else took the slot, the address changed), it says so and
          sends the customer back to pick again. */}
      {step === 3 && !ready && (
        <section className="rounded-[var(--radius-lg)] border border-line bg-surface px-5 py-8 text-center">
          <p className="text-lead font-bold">
            {!locationOk ? "Cần chọn nơi làm" : pickedTime ? "Giờ bạn chọn không còn trống" : "Bạn chưa chọn giờ"}
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-body text-ink-soft">
            {!locationOk
              ? atHome && session && !chosen
                ? "Lưu địa chỉ nơi làm để tính phí di chuyển và gửi lịch."
                : "Chọn lại nơi làm để xem giờ còn trống."
              : pickedTime
                ? `${pickedTime} · ${formatDateLong(date)} vừa có người khác đặt hoặc không còn phù hợp. Chọn giờ khác nhé.`
                : "Chọn ngày và giờ để xem tổng tiền."}
          </p>
          <Button className="mt-5" onClick={() => setStep(2)}>
            {!locationOk ? "Chọn nơi làm" : "Chọn giờ khác"}
          </Button>
        </section>
      )}

      {step === 3 && ready && time && (
        <section className="space-y-4">
          <ServiceSummary name={tpl.name} variant={variantText} price={price} duration={durationMin} />

          <Card className="divide-y divide-line px-4">
            <SummaryRow label="Thời gian" onEdit={() => setStep(2)}>
              {formatDateLong(date, true)}
              <br />
              {time} - {addMinutes(time, durationMin)}
              {quote.urgentFee > 0 && (
                <span className="ml-2 inline-flex items-center gap-0.5 rounded-full bg-warning-soft px-1.5 py-0.5 text-label font-semibold text-warning">
                  <Zap className="size-3" /> Đặt gấp
                </span>
              )}
            </SummaryRow>

            <SummaryRow label="Địa điểm" onEdit={() => setStep(2)}>
              <span className="mb-0.5 flex items-center gap-1 text-label font-normal text-accent">
                {atHome ? <Home className="size-3.5" /> : <Store className="size-3.5" />}
                {atHome ? placeLabelText : spa ? `Tại ${pro.name}` : "Tại studio"}
              </span>
              {atHome
                ? chosen
                  ? [chosen.detail, chosen.district, chosen.city].filter(Boolean).join(", ")
                  : `${area.district}, ${area.city}`
                : pro.studioAddress}
              {atHome && quote.distanceKm !== null && (
                <span className="mt-0.5 flex items-center gap-1.5 text-label font-normal text-ink-soft">
                  <Car className="size-3.5" />~{quote.distanceKm.toLocaleString("vi-VN")} km ·{" "}
                  {quote.travelFee === 0 ? "miễn phí di chuyển" : `phí di chuyển ${formatPrice(quote.travelFee)}`}
                </span>
              )}
              {atHome && !session && (
                <span className="mt-0.5 block text-label font-normal text-ink-soft">Số nhà, đường bạn điền sau khi đăng nhập.</span>
              )}
            </SummaryRow>

            <div className="py-3.5">
              <label className="text-meta text-muted" htmlFor="note">
                Ghi chú cho {pro.name}
              </label>
              <textarea
                id="note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: muốn làm giống mẫu milky, có thú cưng trong nhà, gửi xe ở hầm B1…"
                className={cn(inputClass, "mt-2 resize-none text-body")}
              />
            </div>

            <div className="py-3.5">
              <p className="text-meta text-muted">Ảnh mẫu (tuỳ chọn, tối đa 3): kiểu móng, phong cách makeup bạn muốn</p>
              {session ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {refs.map((r) => (
                    <span key={r.path} className="relative block size-20 overflow-hidden rounded-lg bg-subtle">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.preview} alt="Ảnh mẫu" className="size-full object-cover" />
                      <button
                        type="button"
                        aria-label="Bỏ ảnh này"
                        onClick={() => setRefs((list) => list.filter((x) => x.path !== r.path))}
                        className="absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded-full bg-black/60 text-label text-white"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                  {refs.length < 3 && (
                    <label className={cn("flex size-20 cursor-pointer items-center justify-center rounded-lg border border-dashed border-line text-label text-ink-soft", refBusy && "opacity-50")}>
                      {refBusy ? "Đang tải…" : "+ Thêm ảnh"}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        disabled={refBusy}
                        onChange={async (e) => {
                          const files = [...(e.target.files ?? [])].slice(0, 3 - refs.length)
                          if (!files.length) return
                          setRefBusy(true)
                          try {
                            const added = await Promise.all(files.map(async (f) => ({ path: await uploadImage("references", f), preview: URL.createObjectURL(f) })))
                            setRefs((list) => [...list, ...added].slice(0, 3))
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Chưa tải được ảnh mẫu.")
                          }
                          setRefBusy(false)
                        }}
                      />
                    </label>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-label text-ink-soft">Đăng nhập để gửi ảnh mẫu cho {pro.name}.</p>
              )}
              <p className="mt-1.5 text-label text-muted">Chỉ bạn và {pro.name} xem được ảnh mẫu.</p>
            </div>
          </Card>

          <Card className="space-y-4 p-4">
            {trade !== "beauty" && (
              <div>
                <p className="mb-2 text-meta font-semibold">Ảnh, clip dùng để làm gì?</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["personal", "Cá nhân", "Đăng trang riêng, giữ làm kỷ niệm."],
                      ["commercial", "Kinh doanh", "Bán hàng, quảng cáo, fanpage của shop."],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={usageScope === value}
                      onClick={() => setUsageScope(value)}
                      className={cn(
                        "rounded-[var(--radius-md)] border p-3 text-left transition-colors",
                        usageScope === value ? "border-ink bg-subtle" : "border-line-strong bg-surface hover:border-ink",
                      )}
                    >
                      <span className="block text-body font-semibold">{label}</span>
                      <span className="block text-meta text-ink-soft">{hint}</span>
                    </button>
                  ))}
                </div>
                {usageScope === "commercial" && (
                  <p className="mt-2 text-meta text-ink-soft">
                    {trade === "model"
                      ? `Dùng hình ảnh một người để kinh doanh cần sự đồng ý của họ. ${pro.name} sẽ thấy mục đích này trước khi nhận lịch.`
                      : `${pro.name} sẽ thấy mục đích này trước khi nhận lịch, và hai bên trao đổi thêm về quyền sử dụng qua tin nhắn sau đó.`}
                  </p>
                )}
              </div>
            )}
            <label className="flex cursor-pointer gap-3">
              <input
                type="checkbox"
                checked={consentRepost}
                onChange={(e) => setConsentRepost(e.target.checked)}
                className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]"
              />
              <span className="text-body">
                <span className="font-semibold">Cho {pro.name} đăng ảnh kết quả làm tác phẩm</span>
                <span className="block text-ink-soft">Không bắt buộc. Nếu không chọn, ảnh của bạn chỉ dùng cho bạn.</span>
              </span>
            </label>
          </Card>

          {tpl.deliverable && (
            <p className="flex gap-2 rounded-[var(--radius-lg)] bg-subtle px-4 py-3 text-body">
              <Info className="mt-0.5 size-4 shrink-0" />
              <span>
                Bạn nhận: <b>{variant.deliverable ?? tpl.deliverable}</b>
                {tpl.deliveryDays ? `, trong ${tpl.deliveryDays} ngày sau buổi chụp. Link tải file hiện trong lịch hẹn.` : "."}
              </span>
            </p>
          )}

          <Card className="p-4">
            <p className="mb-2 text-meta text-muted">Thanh toán</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["cash", "Trả trực tiếp sau khi làm", `Tiền mặt hoặc chuyển khoản cho ${pro.name}.`, HandCoins, true],
                  ["online", "Chuyển khoản QR", "Nếu khả dụng, QR sẽ hiện trong chi tiết sau khi đối tác nhận lịch.", CreditCard, false],
                ] as const
              ).map(([value, label, hint, Icon, available]) => (
                <button
                  key={value}
                  type="button"
                  disabled={!available}
                  aria-pressed={payment === value}
                  onClick={() => available && setPayment(value)}
                  className={cn(
                    "flex gap-2.5 rounded-xl border p-3 text-left disabled:opacity-50",
                    payment === value ? "border-ink bg-subtle" : "border-line-strong bg-surface",
                  )}
                >
                  <Icon className={cn("mt-0.5 size-4 shrink-0", payment === value ? "text-ink" : "text-muted")} />
                  <span>
                    <span className="block text-body font-medium">{label}</span>
                    <span className="block text-label text-muted">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>

          {multiple && <Card className="space-y-3 p-4"><p className="font-semibold">Buổi thứ hai (đã gồm trong giá)</p><input aria-label="Ngày buổi thứ hai" type="date" min={date} value={secondDate} onChange={(e) => setSecondDate(e.target.value)} className={inputClass} /><input aria-label="Giờ buổi thứ hai" type="time" step={1800} value={secondTime} onChange={(e) => setSecondTime(e.target.value)} className={inputClass} /><p className="text-label text-muted">Cả hai buổi sẽ được giữ lịch cùng lúc; hệ thống kiểm tra giờ trống khi gửi.</p></Card>}
          {session && time && locationOk && !confirmedQuote && (
            quoteError ? <div role="alert" className="rounded-xl bg-danger-soft p-4 text-body text-danger"><p>{quoteError}</p><Button variant="outline" className="mt-3" onClick={retryQuote}>Thử xác nhận lại giá</Button></div> : <p role="status" className="text-meta text-ink-soft">Đang xác nhận tổng tiền…</p>
          )}
          <PriceBreakdown quote={quote} paymentMethod={payment} />
          {lines.length > 1 && (
            <Card className="space-y-1.5 p-4 text-body">
              <p className="font-semibold">Các món trong lịch</p>
              {lines.map((line) => {
                const v = getVariant(line.templateId, line.variantId)!
                return (
                  <p key={cartLineKey(line)} className="flex justify-between gap-3">
                    <span className="text-ink-soft">
                      {getTemplate(line.templateId)!.name} · {v.label}
                      {v.perPerson ? ` × ${line.quantity} ${v.unit ?? "người"}` : ""}
                    </span>
                    <span className="tabular-nums">{formatPrice((priceOfLine(line) ?? 0) * line.quantity)}</span>
                  </p>
                )
              })}
              <p className="text-label text-muted">Làm liền nhau trong {formatDuration(durationMin)}, tính phí di chuyển một lần.</p>
            </Card>
          )}

          {/* What happens after sending, in the order it happens: the call, then
              until when the booking can be dropped at no cost. */}
          <div className="space-y-2.5 rounded-[var(--radius-lg)] bg-subtle px-4 py-3.5 text-body">
            <p className="flex gap-2.5">
              <Phone className="mt-0.5 size-4 shrink-0 text-accent" />
              {session ? (
                <span>
                  {pro.name} nhận lịch trong app{responseTime ? `, thường trong ${responseTime}` : ""}; nhận rồi thì thấy số{" "}
                  <b>{formatPhone(session.phone)}</b> của bạn để liên hệ.{" "}
                  <Link href="/me/cai-dat" className="font-semibold text-accent underline underline-offset-2">
                    Đổi số
                  </Link>
                </span>
              ) : (
                <span>
                  Bước tiếp theo: đăng nhập (Google, số điện thoại hoặc email) để {pro.name} liên hệ được khi đã nhận lịch. Lựa chọn
                  của bạn được giữ nguyên.
                </span>
              )}
            </p>
            {cancel && (
              <p className="flex gap-2.5">
                <CalendarX2 className="mt-0.5 size-4 shrink-0 text-accent" />
                <span>
                  {cancel.passed
                    ? `Huỷ trước giờ hẹn không mất phí; lịch này đã sát giờ nên nếu cần huỷ, hãy báo Artist sớm.`
                    : <>Huỷ trước giờ hẹn không mất phí; nên huỷ trước <b>{cancel.label}</b> để Artist kịp sắp xếp.</>}{" "}
                  Không cần đặt cọc.{" "}
                  <Link href="/chinh-sach" className="text-accent underline underline-offset-2">
                    Chính sách
                  </Link>
                </span>
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-body text-danger">
              {error}
            </p>
          )}
        </section>
      )}

      {step === 3 && lines.some((line) => needsConductNote(getTemplate(line.templateId)!.category)) && <ConductNote className="mt-6" />}

      {/* The running total is always in view, on every step. */}
      <BottomBar className="md:sticky md:bottom-0 md:bg-canvas/95 md:py-3 md:backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="min-w-0 shrink-0" aria-live="polite">
            <p className="text-label text-muted">{step === 1 ? (lines.length ? `${lines.length} món · ${formatDuration(durationMin)}` : "Chưa chọn món") : ready ? "Tổng" : "Tạm tính"}</p>
            <p className="text-lead font-bold tabular-nums">{formatPrice(step === 1 ? price : quote.total)}</p>
          </div>
          {step > 1 && (
            <Button variant="outline" size="lg" onClick={() => setStep((s) => s - 1)} className="hidden md:inline-flex md:w-40">
              Quay lại
            </Button>
          )}
          <Button
            size="lg"
            className="flex-1"
            disabled={(step < 3 && !canNext) || (step === 3 && ready && !slotError && (slots === null || (Boolean(session) && !confirmedQuote))) || isOwnProfile || paused || busy}
            onClick={() => (step < 3 ? setStep((s) => s + 1) : slotError ? setStep(2) : ready ? void submit() : setStep(2))}
          >
            {step < 3
              ? "Tiếp tục"
              : slotError
                ? "Chọn lại giờ"
                : slots === null
                ? "Đang kiểm tra giờ…"
                : !ready
                  ? "Chọn lại"
                  : busy
                    ? "Đang gửi…"
                    : "Gửi yêu cầu"}
          </Button>
        </div>
      </BottomBar>
    </div>
  )
}

/** Signed out: a district is enough to estimate the travel fee. */
function AreaPicker({
  value,
  onChange,
}: {
  value: { city: string; district: string }
  onChange: (v: { city: string; district: string }) => void
}) {
  return (
    <div className="mt-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-meta font-semibold">Thành phố</span>
          <select
            className={cn(inputClass, "text-body")}
            value={value.city}
            onChange={(e) => onChange({ city: e.target.value, district: "" })}
          >
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <WardSelect
          label="Phường/xã"
          city={value.city}
          value={value.district}
          locate
          onChange={(choice) => onChange({ city: choice.city, district: choice.district })}
        />
      </div>
      <p className="mt-1.5 text-label text-muted">Để tính phí di chuyển. Số nhà, đường bạn điền sau khi đăng nhập.</p>
    </div>
  )
}

function SummaryRow({ label, onEdit, children }: { label: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-3.5 text-body">
      <span className="w-20 shrink-0 text-meta text-muted">{label}</span>
      <span className="min-w-0 flex-1 font-medium">{children}</span>
      <button type="button" onClick={onEdit} className="-my-1 h-8 shrink-0 text-meta font-semibold text-accent underline-offset-2 hover:underline">
        Đổi
      </button>
    </div>
  )
}

function Stepper({ step, onJump }: { step: number; onJump: (s: number) => void }) {
  return (
    <ol className="mb-5 flex items-start">
      {STEPS.map((label, i) => {
        const n = i + 1
        const done = n < step
        const active = n === step
        return (
          <li key={label} className="relative flex flex-1 flex-col items-center">
            {i > 0 && <span className={cn("absolute right-1/2 top-3.5 h-px w-full", n <= step ? "bg-accent" : "bg-line")} />}
            <button
              type="button"
              onClick={() => onJump(n)}
              className={cn("relative z-10 flex size-7 items-center justify-center rounded-full text-label font-semibold", active || done ? "bg-accent text-white" : "bg-subtle-strong text-ink-soft")}
            >
              {done ? <Check className="size-3.5" /> : n}
            </button>
            <span className={cn("mt-1.5 text-label", active ? "font-medium text-ink" : "text-muted")}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

function ServiceSummary({ name, variant, price, duration }: { name: string; variant: string; price: number; duration: number }) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="font-semibold">{name}</p>
        <p className="flex flex-wrap items-center gap-1 text-body text-ink-soft">
          {variant} · <Clock className="size-3.5" /> {formatDuration(duration)}
        </p>
      </div>
      <p className="shrink-0 text-lg font-semibold">{formatPrice(price)}</p>
    </Card>
  )
}

function PlaceOption({
  active,
  disabled,
  onClick,
  icon,
  children,
}: {
  active: boolean
  disabled?: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-11 items-center justify-center gap-2 rounded-full border text-body transition-colors disabled:opacity-40",
        active ? "border-accent bg-accent font-semibold text-white" : "border-line text-ink hover:border-ink",
      )}
    >
      {icon}
      {children}
    </button>
  )
}
