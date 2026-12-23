"use client"

import { bookingActions } from "@/lib/booking-actions"
import { paymentView, type PaymentState } from "@/lib/payments/checkout"
import { rebookHref } from "@/lib/service-cart"
import { useNow } from "@/lib/clock"

import { BookingPayment } from "@/components/booking-payment"
import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { useParams } from "next/navigation"
import { CalendarDays, CalendarPlus, Home, Info, MapPinned, MessageSquare, Phone, Store, Timer } from "lucide-react"
import { BookingContract } from "@/components/booking-contract"
import { AddOnServices, PaymentReceipt, ProNoShowDispute, ProposeNewTime, ReferencePhotos, TravelStatus } from "@/components/booking-disputes"
import { ProCard } from "@/components/beauty"
import { bookingImage, DeclineForm } from "@/components/booking-card"
import {
  BookingTimeline,
  bookingTimes,
  ComboPartners,
  CustomerFinish,
  CustomerHistory,
  CustomerReviewStatus,
  DeliveryPanel,
  NoShowDispute,
  ReviewCustomer,
  VoucherPanel,
} from "@/components/booking-extras"
import { FEE_BLOCK_REASON, FeeDueCard, useFeeOwed } from "@/components/fee-due"
import { PriceBreakdown } from "@/components/price-breakdown"
import { MessageButton } from "@/components/message-button"
import { ReportButton } from "@/components/report-button"
import { ShareBooking } from "@/components/share-booking"
import { RequireSession } from "@/components/require-session"
import { Avatar, BottomBar, Button, ButtonLink, Card, EmptyState, PageHeader, StatusBadge, buttonClass, inputClass } from "@/components/ui"
import { formatPhone } from "@/lib/auth/phone"
import { actions, useAct } from "@/lib/client-actions"
import { getTemplate } from "@/lib/catalog"
import { getPro, servicesOf, useApp, type AppState } from "@/lib/store"
import { POLICY, hoursUntilStart } from "@/lib/pricing"
import { bookingChatOpen, reviewWindow } from "@/lib/connection"
import { rankScore } from "@/lib/trust"
import type { Booking, Pro } from "@/lib/types"
import { addMinutes, cn, formatDateLong, formatDuration, formatPrice, localDate, localTime, toTimestamptz, todayISO } from "@/lib/utils"

/** Same wait as mark_no_show() in the database. */
const NO_SHOW_WAIT_MINUTES = 15

export default function BookingDetailPage() {
  return (
    <div className="mx-auto max-w-2xl md:pt-4">
      <PageHeader title="Chi tiết lịch hẹn" back />
      <RequireSession>
        <BookingDetail />
      </RequireSession>
    </div>
  )
}

function BookingDetail() {
  const { id } = useParams<{ id: string }>()
  const state = useApp()
  const { bookings, session } = state
  const act = useAct()
  const booking = bookings.find((b) => b.id === id)
  const [payment, setPayment] = React.useState<PaymentState | null>(null)
  const [confirmCancel, setConfirmCancel] = React.useState(false)
  const [confirmDecline, setConfirmDecline] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const now = useNow()
  const owed = useFeeOwed()

  const isPro = session?.role === "pro" && booking?.proId === session.proId
  const isCustomer = session?.role === "customer" && booking?.mine

  if (!booking || (!isPro && !isCustomer)) {
    return (
      <EmptyState
        icon={<CalendarDays className="size-6" />}
        title="Không tìm thấy lịch hẹn"
        text="Lịch hẹn không tồn tại hoặc không thuộc tài khoản ở chế độ hiện tại."
        action={<ButtonLink href={session?.role === "pro" ? "/studio/schedule" : "/bookings"}>Về danh sách</ButtonLink>}
      />
    )
  }

  const pro = getPro(state, booking.proId)
  if (!pro) {
    return (
      <EmptyState
        icon={<CalendarDays className="size-6" />}
        title="Artist không còn hoạt động"
        text="Hồ sơ của Artist trong lịch hẹn này đã bị ẩn. Liên hệ hỗ trợ nếu bạn cần giúp."
        action={<ButtonLink href="/bookings">Về danh sách</ButtonLink>}
      />
    )
  }
  const { online, waiting, unverified, amount } = paymentView(booking, payment)
  const image = bookingImage(state, booking)
  const { active, canCancel, canStart, canComplete } = bookingActions(booking.status, bookingTimes(booking).startsAt.getTime(), now)
  const run = (fn: () => Promise<{ error?: string }>, done?: string) =>
    void act(fn, done).then((message) => setError(message))
  const freeCancel = hoursUntilStart(booking.date, booking.time, new Date(now)) >= POLICY.freeCancelHours

  const onLocation = Boolean(getTemplate(booking.templateId)?.onLocation)

  return (
    <div className="space-y-4">
      <BookingTimeline booking={booking} />
      <BookingContract booking={booking} />
      <TravelStatus booking={booking} isPro={isPro} />
      <ReferencePhotos booking={booking} isPro={isPro} />
      <DeliveryPanel booking={booking} isPro={isPro} />
      <ComboPartners booking={booking} />

      <Card className="flex items-center gap-3 p-4">
        {isPro ? <Avatar name={booking.customerName} size={48} /> : <Avatar name={pro.name} tone={pro.tone} src={pro.avatar} size={48} />}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{isPro ? booking.customerName : pro.name}</p>
          <p className="text-label text-muted">
            {/* The number comes with the match and goes when the job ends. */}
            {isPro ? (booking.customerPhone ? `Khách hàng · ${formatPhone(booking.customerPhone)}` : "Khách hàng") : pro.title}
          </p>
        </div>
        <StatusBadge status={booking.status} label={booking.status === "completed" && booking.delivery && !booking.delivery.acceptedAt ? booking.delivery.deliveredAt ? "Chờ xác nhận sản phẩm" : "Chờ giao sản phẩm" : undefined} />
      </Card>

      <Card className="flex items-center gap-3 p-3">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-subtle">
          {image && <Image src={image} alt="" fill sizes="64px" className="object-cover" />}
        </div>
        <div>
          <p className="font-semibold">{booking.serviceName}</p>
          <p className="text-body text-ink-soft">
            {booking.variantLabel}
            {booking.quantity > 1 && !booking.lines ? ` · ${booking.quantity} người` : ""} · {formatPrice(booking.quote.servicePrice)} ·{" "}
            {formatDuration(booking.durationMin)}
          </p>
          {booking.lines && (
            <ul className="mt-1.5 space-y-0.5 text-meta text-ink-soft">
              {booking.lines.map((line) => (
                <li key={line.id} className="flex justify-between gap-3">
                  <span>{line.serviceName} · {line.variantLabel}{line.quantity > 1 ? ` × ${line.quantity}` : ""}</span>
                  <span className="tabular-nums">{formatPrice(line.servicePrice)}</span>
                </li>
              ))}
            </ul>
          )}
          {booking.source === "job" && <p className="mt-0.5 text-label text-accent">Từ yêu cầu đã đăng</p>}
        </div>
      </Card>

      <Card className="divide-y divide-line px-4 text-body">
        <div className="flex gap-4 py-3.5">
          <span className="w-20 shrink-0 text-meta text-muted">Thời gian</span>
          <span className="font-medium">
            {formatDateLong(booking.date, true)}
            <br />
            {booking.time} - {addMinutes(booking.time, booking.durationMin)}
          </span>
        </div>
        <div className="flex gap-4 py-3.5">
          <span className="w-20 shrink-0 text-meta text-muted">Địa điểm</span>
          <span className="font-medium">
            <span className="mb-0.5 flex items-center gap-1 text-label font-normal text-accent">
              {booking.atHome ? <Home className="size-3.5" /> : <Store className="size-3.5" />}
              {booking.atHome ? (onLocation ? "Địa điểm khách chọn" : "Làm tại nhà khách") : "Tại studio"}
            </span>
            {booking.address}
          </span>
        </div>
        {(booking.usageScope === "commercial" || booking.consentRepost || onLocation) && (
          <div className="flex gap-4 py-3.5">
            <span className="w-20 shrink-0 text-meta text-muted">Hình ảnh</span>
            <span className="text-ink-soft">
              {booking.usageScope === "commercial" ? "Dùng cho kinh doanh" : "Dùng cá nhân"}
              <br />
              {booking.consentRepost ? "Khách đồng ý cho đăng làm tác phẩm" : "Không đăng làm tác phẩm"}
            </span>
          </div>
        )}
        {booking.note && (
          <div className="flex gap-4 py-3.5">
            <span className="w-20 shrink-0 text-meta text-muted">Ghi chú</span>
            <span className="text-ink-soft">{booking.note}</span>
          </div>
        )}
      </Card>

      {booking.status !== "pending" && <BookingPayment
        key={`${booking.id}:${booking.status}:${Boolean(booking.paidAt)}`}
        id={booking.id} customer={!isPro} onChange={setPayment}
      />}
      <PriceBreakdown
        quote={booking.quote} paymentMethod={online ? "online" : "cash"} waitingForQr={waiting}
        unverified={unverified} forPro={isPro} discount={Math.max(0, booking.quote.total - amount)}
        closed={!active && booking.status !== "completed"} received={Boolean(booking.paidAt)}
      />
      {isCustomer && !waiting && !online && !booking.paidAt && <VoucherPanel booking={booking} />}

      {error && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-body text-danger">
          {error}
        </p>
      )}

      {isPro && booking.status === "pending" && (
        <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-meta text-warning">
          <Timer className="mt-0.5 size-4 shrink-0" />
          Xem giờ, địa chỉ và yêu cầu ở trên rồi bấm Nhận lịch trước {deadlineText(booking.confirmBy, now)}. Nhận rồi thì hai bên
          nhắn tin và gọi được cho nhau.
        </p>
      )}
      {isPro && booking.status === "pending" && <FeeDueCard />}
      {isPro && booking.status === "pending" && <CustomerHistory booking={booking} />}

      {isCustomer && booking.status === "pending" && <CustomerConfirmWait booking={booking} proName={pro.name} />}
      {isCustomer && <CustomerFinish booking={booking} waitingForQr={waiting} />}
      {isCustomer && <NoShowDispute booking={booking} />}

      {isCustomer && active && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => downloadIcs(booking, pro.name)} className={buttonClass("soft", "sm")}>
            <CalendarPlus className="size-4" /> Thêm vào lịch
          </button>
          {!booking.atHome && booking.address && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("soft", "sm")}
            >
              <MapPinned className="size-4" /> Chỉ đường tới studio
            </a>
          )}
        </div>
      )}

      {/* Once the time has come, the job is done or the freelancer did not
          come (CustomerFinish above); cancelling is for before. */}
      {isCustomer && canCancel && (
        <div className="space-y-2">
          <p className="flex gap-2 text-label text-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            {online
              ? "Nếu huỷ, mở lại chi tiết lịch và chọn Yêu cầu hoàn tiền để gửi thông tin nhận tiền. Liên hệ hỗ trợ nếu cần đối soát."
              : freeCancel
                ? "Huỷ trước giờ hẹn không mất phí. Nên huỷ sớm để Artist kịp sắp xếp."
                : `Đã sát giờ hẹn (dưới ${POLICY.freeCancelHours} tiếng). Huỷ vẫn không mất phí, nhưng hãy báo ${pro.name} sớm. Huỷ sát giờ nhiều lần có thể bị hạn chế tài khoản.`}
          </p>
          {!booking.rescheduleTo && !booking.lines && <ProposeNewTime booking={booking} />}
          {/* Cancelling is possible, not the point of the page: a text button,
              with one more tap to confirm. */}
          {confirmCancel ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-danger-soft px-3.5 py-2.5">
              <span className="flex-1 text-body font-semibold text-danger">Huỷ lịch hẹn này?</span>
              <Button variant="ghost" size="sm" onClick={() => setConfirmCancel(false)}>
                Giữ lịch
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  run(() => actions.setBookingStatus(booking.id, "cancelled", "Khách huỷ lịch"), "Đã huỷ lịch hẹn")
                  setConfirmCancel(false)
                }}
              >
                Xác nhận huỷ
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="inline-flex min-h-11 items-center text-body font-semibold text-danger underline underline-offset-4"
            >
              Huỷ lịch
            </button>
          )}
        </div>
      )}

      {active && (isPro || (booking.status !== "pending" && booking.proPhone)) && (
        <BottomBar>
          {/* Before the person accepts, calling is their move: the number
              appears once they have confirmed. */}
          {isCustomer && booking.proPhone && (
            <a href={`tel:${booking.proPhone.replace(/\s/g, "")}`} className={buttonClass("primary", "lg", "w-full")}>
              <Phone className="size-4" /> Gọi {booking.proName}
            </a>
          )}
          {isPro && booking.status === "pending" && confirmDecline && (
            <DeclineForm booking={booking} onCancel={() => setConfirmDecline(false)} />
          )}
          {isPro && booking.status === "pending" && !confirmDecline && (
            <>
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <Button variant="ghost" size="lg" onClick={() => setConfirmDecline(true)}>
                  Từ chối
                </Button>
                {/* The database refuses it while a fee is owed; say so before the tap. */}
                <Button
                  size="lg"
                  disabled={owed > 0}
                  onClick={() => run(() => actions.setBookingStatus(booking.id, "confirmed"), "Đã nhận lịch")}
                >
                  Nhận lịch
                </Button>
              </div>
              {owed > 0 && <p className="mt-2 text-center text-meta text-danger">{FEE_BLOCK_REASON}</p>}
            </>
          )}
          {isPro && (booking.status === "confirmed" || booking.status === "in_progress") && (
            <div className="grid grid-cols-2 gap-2">
              {booking.customerPhone ? (
                <a href={`tel:${booking.customerPhone.replace(/\s/g, "")}`} className={buttonClass("outline", "lg")}>
                  <Phone className="size-4" /> Gọi khách
                </a>
              ) : (
                <MessageButton booking={booking} label="Nhắn khách" className="h-12" />
              )}
              {booking.status === "confirmed" && (
                <Button size="lg" disabled={!canStart || waiting} onClick={() => run(() => actions.setBookingStatus(booking.id, "in_progress"), "Đã bắt đầu làm")}>
                  Bắt đầu làm
                </Button>
              )}
              {(booking.status === "in_progress" || canComplete) && <Button
                size="lg"
                className={booking.status === "confirmed" ? "col-span-2" : undefined}
                variant={booking.status === "confirmed" ? "outline" : "primary"}
                disabled={!canComplete || waiting}
                onClick={() => run(() => actions.setBookingStatus(booking.id, "completed"), "Đã đánh dấu hoàn thành")}
              >
                Đánh dấu hoàn thành
              </Button>}
            </div>
          )}
          {isPro && booking.status === "confirmed" && !canStart && (
            <p className="mt-2 text-center text-meta text-muted">Bấm bắt đầu khi đã tới nơi, từ 15 phút trước giờ hẹn.</p>
          )}
          {isPro && booking.status === "in_progress" && !canComplete && (
            <p className="mt-2 text-center text-meta text-muted">
              Bấm hoàn thành được từ {booking.time}, {formatDateLong(booking.date)}.
            </p>
          )}
        </BottomBar>
      )}

      {/* The awkward outcomes, kept out of the main bar but not hidden away:
          a job the freelancer has to give back, a time that has to move, and a
          customer who was not there. */}
      {isPro && active && <ProTrouble booking={booking} onError={setError} />}
      {isPro && <ReviewCustomer booking={booking} />}
      {booking.rescheduleTo && canCancel && ((isCustomer && booking.rescheduleBy === "pro") || (isPro && booking.rescheduleBy === "customer")) && (
        <RescheduleOffer booking={booking} from={isCustomer ? booking.proName : booking.customerName} onError={setError} />
      )}
      {booking.rescheduleTo && canCancel && ((isCustomer && booking.rescheduleBy === "customer") || (isPro && booking.rescheduleBy === "pro")) && (
        <p className="text-center text-meta text-muted">
          Đã đề nghị đổi sang {localTime(booking.rescheduleTo)}, {formatDateLong(localDate(booking.rescheduleTo))}. Đang chờ bên kia trả lời.
        </p>
      )}
      {!unverified && !waiting && (!online || booking.paidAt) && <PaymentReceipt booking={booking} isPro={isPro} />}
      {isCustomer && !waiting && !online && <AddOnServices booking={booking} />}
      {isPro && <ProNoShowDispute booking={booking} />}

      {!active && isCustomer && (booking.status === "declined" || booking.status === "expired") && (
        <Alternatives state={state} booking={booking} pro={pro} />
      )}

      {isCustomer && <CustomerReviewStatus booking={booking} />}
      {!active && isCustomer && booking.status !== "declined" && booking.status !== "expired" && (
        <div className="grid grid-cols-2 gap-2">
          {/* Written but still blind: it can be changed until it is published or the 14 days end. */}
          {booking.status === "completed" && !booking.review?.publishedAt && reviewWindow(booking.completedAt, new Date(now)).open ? (
            <ButtonLink href={`/bookings/${booking.id}/review`} variant="outline">
              {booking.review ? "Sửa đánh giá" : "★ Đánh giá"}
            </ButtonLink>
          ) : (
            <ButtonLink href={`/pros/${pro.id}`} variant="outline">
              Xem hồ sơ
            </ButtonLink>
          )}
          <ButtonLink href={rebookHref(booking)}>Đặt lại</ButtonLink>
        </div>
      )}
      {/* Chat comes with the match: open while accepted and not over. */}
      {bookingChatOpen(booking.status) ? (
        <div className="flex justify-center pt-2">
          <MessageButton booking={booking} label={isPro ? "Nhắn tin với khách" : `Nhắn tin với ${pro.name}`} />
        </div>
      ) : booking.status === "pending" ? (
        <p className="flex items-center justify-center gap-2 pt-2 text-meta text-muted">
          <MessageSquare className="size-4" />
          {isPro ? "Nhắn tin mở khi bạn nhận lịch" : "Nhắn tin mở khi Artist nhận lịch"}
        </p>
      ) : null}

      <div className="flex flex-col items-center gap-2 pt-1">
        {isCustomer && active && <ShareBooking booking={booking} />}
        <ReportButton bookingId={booking.id} targetAccountId={isPro ? booking.customerId : null} />
        <Link href={isPro ? "/tro-giup?ban=doi-tac" : "/tro-giup"} className="text-meta text-muted underline underline-offset-2">
          Trễ giờ, vắng mặt, phát sinh, chất lượng: xem cách xử lý
        </Link>
      </div>

      {isPro && (
        <p className="text-center text-label text-muted">
          <Link href="/studio/schedule" className="underline underline-offset-2">
            Về lịch làm
          </Link>
        </p>
      )}
    </div>
  )
}

/** "09:00", or "09:00 ngày mai": a request sent at night may be answered the next morning. */
function deadlineText(confirmBy: string, now: number) {
  return `${localTime(confirmBy)}${localDate(confirmBy) > todayISO(now) ? " ngày mai" : ""}`
}

/**
 * The person has until confirm_by to accept; after that the database
 * lets the request lapse. The customer sees the real deadline, not a promise.
 */
function CustomerConfirmWait({ booking, proName }: { booking: Booking; proName: string }) {
  const now = useNow()
  const deadline = Date.parse(booking.confirmBy)
  if (!Number.isFinite(deadline)) return null
  const minutes = Math.max(0, Math.round((deadline - now) / 60000))
  const left = minutes >= 60 ? `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút` : `${minutes} phút`
  return (
    <div className="rounded-xl bg-subtle px-3.5 py-3 text-body">
      <p className="flex items-center gap-2 font-semibold text-accent-dark">
        <Timer className="size-4 shrink-0" />
        {minutes === 0 ? "Đã hết thời gian chờ nhận lịch" : `Chờ ${proName} nhận lịch · còn ${left}`}
      </p>
      <p className="mt-1 flex gap-2 text-meta text-ink-soft">
        <MessageSquare className="mt-0.5 size-3.5 shrink-0" />
        <span>
          {proName} xem lịch và bấm nhận trong app trước {deadlineText(booking.confirmBy, now)}. Nhận rồi thì hai bên nhắn tin, gọi
          được cho nhau. Không ai nhận thì lịch tự huỷ, bạn
          không mất gì.
        </span>
      </p>
    </div>
  )
}

/**
 * Declined or lapsed: rebooking the same person is the wrong suggestion. Up to
 * three others who list the same service in the same city and take bookings.
 */
function Alternatives({ state, booking, pro }: { state: AppState; booking: Booking; pro: Pro }) {
  const others = state.pros
    .filter(
      (p) =>
        p.id !== pro.id &&
        p.published &&
        p.acceptingJobs &&
        p.city === pro.city &&
        servicesOf(state, p.id).some((s) => s.templateId === booking.templateId),
    )
    .sort((a, b) => rankScore(b) - rankScore(a))
    .slice(0, 3)
  return (
    <section>
      <h2 className="text-lead font-bold tracking-tight">Người khác nhận dịch vụ này</h2>
      {others.length ? (
        <ul className="mt-3 space-y-3">
          {others.map((p) => (
            <li key={p.id}>
              <ProCard pro={p} />
              <ButtonLink href={`/book/${p.id}?service=${booking.templateId}`} size="sm" className="mt-2 w-full">
                Đặt với {p.name}
              </ButtonLink>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-body text-ink-soft">
          Chưa có ai khác ở {pro.city} nhận {booking.serviceName.toLowerCase()}.{" "}
          <Link href={`/requests/new?service=${booking.templateId}`} className="font-semibold text-accent underline underline-offset-2">
            Đăng yêu cầu
          </Link>
          : Artist quanh bạn được báo, ai nhận trước sẽ làm.
        </p>
      )}
    </section>
  )
}

/** An .ics file for the phone's calendar, built here: nothing is sent anywhere. */
function downloadIcs(booking: Booking, proName: string) {
  const start = new Date(toTimestamptz(booking.date, booking.time))
  const end = new Date(start.getTime() + booking.durationMin * 60_000)
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  const text = (s: string) => s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\n/g, "\\n")
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//360dep//Lich hen//VI",
    "BEGIN:VEVENT",
    `UID:${booking.id}@360dep.vn`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(`${booking.serviceName} · ${proName}`)}`,
    booking.address ? `LOCATION:${text(booking.address)}` : "",
    `DESCRIPTION:${text(`Lịch hẹn trên 360đẹp: ${window.location.origin}/bookings/${booking.id}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean)
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }))
  const a = document.createElement("a")
  a.href = url
  a.download = `360dep-lich-hen-${booking.date}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** What a freelancer does when a job cannot go ahead as booked. */
function ProTrouble({ booking, onError }: { booking: Booking; onError: (message: string | null) => void }) {
  const act = useAct()
  const [mode, setMode] = React.useState<"none" | "cancel" | "reschedule" | "noshow">("none")
  const [reason, setReason] = React.useState("")
  const [date, setDate] = React.useState(booking.date)
  const [time, setTime] = React.useState(booking.time)

  const run = (fn: () => Promise<{ error?: string }>, done: string) =>
    void act(fn, done).then((message) => {
      onError(message)
      if (!message) setMode("none")
    })

  // mark_no_show refuses until 15 minutes after the start, so the button waits
  // as long. A clock keeps it appearing without a reload.
  const now = useNow()
  const start = bookingTimes(booking).startsAt.getTime()
  const { canCancel } = bookingActions(booking.status, start, now)
  const noShowFrom = start + NO_SHOW_WAIT_MINUTES * 60_000
  const canReportNoShow = booking.status !== "pending" && now >= noShowFrom
  const travelFee = booking.quote.travelFee

  if (mode === "none" || (!canCancel && mode !== "noshow") || (mode === "reschedule" && booking.rescheduleTo)) {
    return (
      <div className="flex flex-wrap gap-3 text-meta">
        {canCancel && !booking.lines && !booking.rescheduleTo && (
          <button type="button" className="text-muted underline underline-offset-2" onClick={() => setMode("reschedule")}>
            Đề nghị đổi giờ
          </button>
        )}
        {/* cancel_booking refuses from the start time: after that the job ends by completion or a no-show. */}
        {canCancel && (
          <button type="button" className="text-muted underline underline-offset-2" onClick={() => setMode("cancel")}>
            Huỷ job này
          </button>
        )}
        {canReportNoShow && (
          <button type="button" className="text-muted underline underline-offset-2" onClick={() => setMode("noshow")}>
            Khách vắng mặt
          </button>
        )}
      </div>
    )
  }

  return (
    <Card className="space-y-3 p-4">
      {mode === "reschedule" && (
        <>
          <p className="text-body font-semibold">Đề nghị giờ khác</p>
          <p className="text-label text-muted">Khách phải đồng ý thì lịch mới đổi. Gọi trước cho khách sẽ nhanh hơn.</p>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              aria-label="Ngày mới"
              className={cn(inputClass, "text-body")}
              value={date}
              min={todayISO(now)}
              onChange={(e) => setDate(e.target.value)}
            />
            <input
              type="time"
              aria-label="Giờ mới"
              step={1800}
              className={cn(inputClass, "text-body")}
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
        </>
      )}

      {mode !== "reschedule" && (
        <>
          <p className="text-body font-semibold">
            {mode === "cancel" ? "Huỷ job đã nhận" : "Báo khách vắng mặt"}
          </p>
          <p className="text-label text-muted">
            {mode === "cancel"
              ? "Khách không mất phí. Lý do gửi kèm cho khách."
              : `Chỉ báo khi bạn đã tới nơi và chờ quá ${NO_SHOW_WAIT_MINUTES} phút.${
                  travelFee > 0
                    ? ` 360đẹp bù phí di chuyển ${formatPrice(travelFee)} vào ví bạn sau 24 giờ nếu khách không khiếu nại.`
                    : ""
                }`}
          </p>
          <input
            className={cn(inputClass, "text-body")}
            placeholder="Lý do (gửi cho khách)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </>
      )}

      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={() => setMode("none")}>
          Quay lại
        </Button>
        {mode === "reschedule" && (
          <Button size="sm" onClick={() => run(() => actions.requestReschedule(booking.id, date, time), "Đã gửi đề nghị đổi giờ")}>
            Gửi đề nghị
          </Button>
        )}
        {mode === "cancel" && (
          <Button variant="danger" size="sm" onClick={() => run(() => actions.setBookingStatus(booking.id, "cancelled", reason), "Đã huỷ job")}>
            Xác nhận huỷ
          </Button>
        )}
        {mode === "noshow" && (
          <Button variant="danger" size="sm" onClick={() => run(() => actions.setBookingStatus(booking.id, "no_show", reason), "Đã báo khách vắng mặt")}>
            Xác nhận vắng mặt
          </Button>
        )}
      </div>
    </Card>
  )
}

/** The customer answering a time the freelancer proposed. */
function RescheduleOffer({ booking, from, onError }: { booking: Booking; from: string; onError: (message: string | null) => void }) {
  const act = useAct()
  const when = booking.rescheduleTo
  if (!when) return null
  return (
    <Card className="p-4 ring-1 ring-warning/40">
      <p className="text-body font-semibold">{from} đề nghị đổi sang giờ khác</p>
      <p className="mt-0.5 text-meta text-ink-soft">
        {formatDateLong(localDate(when), true)} · {localTime(when)}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void act(() => actions.respondReschedule(booking.id, false), "Đã giữ giờ cũ").then(onError)}
        >
          Giữ giờ cũ
        </Button>
        <Button size="sm" onClick={() => void act(() => actions.respondReschedule(booking.id, true), "Đã đổi giờ hẹn").then(onError)}>
          Đồng ý đổi
        </Button>
      </div>
    </Card>
  )
}
