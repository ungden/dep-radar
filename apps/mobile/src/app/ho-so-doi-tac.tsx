import * as React from "react"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import { router, useFocusEffect, useLocalSearchParams } from "expo-router"
import * as WebBrowser from "expo-web-browser"
import { ActivityIndicator, ScrollView, TextInput, View } from "react-native"
import { POLICY, allowsPackageNote, CATEGORIES, CITIES, districtsOf, getTemplate, PACKAGE_NOTE_MAX, partnerTemplatesByCategory, perUnitSuffix, tierLabels, PRICE_LEVEL_NOTE, partnerProgress, partnerProgressText, suggestedBio, suggestedTitle, DEFAULT_WORKING_WINDOWS, IDENTITY_VERIFICATION_OPEN, PARTNER_PLEDGE, SPA, SPA_AMENITIES, SPA_CATEGORIES, MAX_SPA_BEDS, type PartnerSetup, type CategoryId, type ProKind } from "@/shared"
import { imageUrl, webLink } from "@/data/links"
import { rpc, supabase } from "@/data/supabase"
import { uploadAvatar } from "@/data/works"
import { useApp } from "@/state/app"
import { colors, gutter, radius, fonts, hairline } from "@/theme"
import { WardPicker } from "@/components/ward-picker"
import { TimeField } from "@/components/time-field"
import { Button } from "@/ui/button"
import { Icon } from "@/ui/icon"
import { Txt } from "@/ui/text"
import { Press } from "@/ui/press"
import { formatPrice } from "@/data/format"

export default function PartnerProfile() {
  const { uid } = useApp()
  // A draft contains the partner's address, rates and review notes.
  return <PartnerProfileForm key={uid} />
}

function PartnerProfileForm() {
  const app = useApp()
  const { studioBookingOpen } = app
  const params = useLocalSearchParams<{ step?: string; kind?: string }>()
  // Opened from Studio to change one thing (prices, hours, area…): only that part, then back.
  const single = params.step !== undefined
  const [step, setStep] = React.useState(Math.min(5, Math.max(0, Number(params.step) || 0)))
  const [editing, setEditing] = React.useState<string | null>(null)
  // A reminder tapped while this screen is already open moves it to that part.
  const [openedStep, setOpenedStep] = React.useState(params.step)
  if (params.step !== openedStep) {
    setOpenedStep(params.step)
    if (params.step !== undefined) { setStep(Math.min(5, Math.max(0, Number(params.step) || 0))); setEditing(null) }
  }
  const [setup, setSetup] = React.useState<PartnerSetup | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  // Null until they type: the line is written from the jobs they pick.
  const [ownTitle, setTitle] = React.useState<string | null>(null)
  // The same for the introduction: written from what they told us until they change it.
  const [ownBio, setBio] = React.useState<string | null>(null)
  const [categories, setCategories] = React.useState<CategoryId[]>([])
  const [city, setCity] = React.useState(CITIES[0])
  const [district, setDistrict] = React.useState("")
  const [home, setHome] = React.useState(true)
  const [studio, setStudio] = React.useState("")
  const [radiusKm, setRadiusKm] = React.useState("10")
  const [equipment, setEquipment] = React.useState("")
  // A spa (owner, 08/11/2026): a place with beds, where customers come.
  const [kind, setKind] = React.useState<ProKind>(params.kind === "spa" ? "spa" : "artist")
  const [spaName, setSpaName] = React.useState("")
  const [beds, setBeds] = React.useState("2")
  const [amenities, setAmenities] = React.useState<string[]>([])
  const [hours, setHours] = React.useState<{ weekday: number; start: string; end: string }[]>([])
  const [agree, setAgree] = React.useState(false)
  // Working hours: the same every working day unless the partner asks for more.
  const [perDay, setPerDay] = React.useState(false)
  // Sign-up, first step: what you do, then where.
  const [firstPart, setFirstPart] = React.useState<"what" | "where">("what")
  const [prices, setPrices] = React.useState<Record<string, number>>({})
  // The partner's own words on each package (makeup); empty means the catalogue's "Bao gồm".
  const [notes, setNotes] = React.useState<Record<string, string>>({})
  const scroller = React.useRef<ScrollView>(null)
  const editOnlyRef = React.useRef(false)
  const cardY = React.useRef<Record<string, number>>({})
  const initialized = React.useRef(false)
  const sequence = React.useRef(0)
  const load = React.useCallback(async () => {
    const request = ++sequence.current
    const r = await rpc<PartnerSetup>("partner_setup", {})
    if (request !== sequence.current) return
    if (!r.ok) { setError(r.error); return }
    setError(null)
    setSetup(r.data)
    if (!initialized.current && r.data.profile) {
      const p = r.data.profile
      setTitle(p.title || null); setCategories(p.categories); setCity(p.city); setDistrict(p.district)
      setHome(p.home_service); setStudio(p.studio_address ?? ""); setRadiusKm(String(p.max_travel_km)); setEquipment(p.equipment ?? "")
      setKind(p.kind === "spa" ? "spa" : "artist"); setSpaName(p.display_name ?? ""); setBeds(String(p.beds ?? 2)); setAmenities(p.amenities ?? [])
      // An unfinished profile opens where it was left.
      if (params.step === undefined && !p.published) setStep(partnerProgress(r.data).find((x) => !x.done)?.screen ?? 5)
      setHours(r.data.hours.map((h) => ({ weekday: h.weekday, start: timeLabel(h.startMin), end: timeLabel(h.endMin) })))
    }
    initialized.current = true
  }, [params.step])
  useFocusEffect(React.useCallback(() => { if (app.uid) void load() }, [app.uid, load]))
  const mutate = async (fn: string, args: Record<string, unknown>, next?: number): Promise<boolean> => {
    setBusy(true); setError(null)
    try {
      const r = await rpc(fn, args)
      if (!r.ok) { setError(r.error); return false }
      await load(); await app.refresh()
      if (editOnlyRef.current && fn !== "save_pro_service") { router.back(); return true }
      if (next !== undefined) setStep(next)
      return true
    } catch { setError("Không lưu được. Thông tin đang nhập vẫn giữ nguyên; thử lại khi có mạng."); return false }
    finally { setBusy(false) }
  }
  // Saved as soon as it is chosen, so leaving the screen does not lose it.
  const pickAvatar = async (camera: boolean) => {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return setError("Bật quyền camera cho 360đẹp trong Cài đặt để chụp ảnh.")
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false }
    const picked = camera ? await ImagePicker.launchCameraAsync({ ...options, cameraType: ImagePicker.CameraType.front }) : await ImagePicker.launchImageLibraryAsync(options)
    if (picked.canceled) return
    setBusy(true); setError(null)
    try {
      const url = await uploadAvatar(app.uid!, picked.assets[0])
      const r = await rpc("save_partner_profile", { p_profile: { avatarPath: url } })
      if (!r.ok) { setError(r.error); return }
      await load(); await app.refresh()
    } catch (e) { setError(e instanceof Error ? e.message : "Tải ảnh không thành công, thử lại nhé.") }
    finally { setBusy(false) }
  }
  const bio = ownBio ?? (setup?.profile ? setup.profile.bio || suggestedBio(setup.profile) : "")
  const submit = async () => {
    // The introduction they just read goes with the profile, if it changed.
    if (bio.trim() !== (setup?.profile?.bio ?? "") && !(await mutate("save_partner_profile", { p_profile: { bio } }))) return
    // The answer is at the top of the page; the button they pressed is at the bottom.
    if (await mutate("submit_partner_profile", { p_agree: agree })) scroller.current?.scrollTo({ y: 0, animated: true })
  }
  const hideProfile = async () => {
    setBusy(true); setError(null)
    try {
      const { error } = await supabase.from("pros").update({ published: false }).eq("id", app.uid!)
      if (error) setError(error.message)
      else { await load(); await app.refresh() }
    } catch { setError("Không lưu được. Thử lại khi có mạng.") }
    finally { setBusy(false) }
  }
  if (!app.uid) return <View style={{ padding: gutter, gap: 12 }}><Txt>Đăng nhập để tạo hồ sơ đối tác.</Txt><Button label="Đăng nhập" onPress={() => router.push("/login")} /></View>
  if (!app.me.account?.phone) return <View style={{ padding: gutter, gap: 12 }}><Txt>Thêm số điện thoại để khách liên hệ sau khi bạn nhận lịch.</Txt><Button label="Thêm số điện thoại" onPress={() => router.push("/so-dien-thoai")} /></View>
  if (!setup) return <View style={{ padding: gutter, gap: 12 }}>{error ? <><Txt color={colors.danger}>{error}</Txt><Button label="Thử lại" onPress={() => void load()} /></> : <ActivityIndicator />}</View>
  const tpl = editing ? getTemplate(editing) : null
  const spa = kind === "spa"
  const title = ownTitle ?? suggestedTitle(categories, spa)
  // A live profile opened on one step is an edit screen, not the sign-up wizard.
  const editOnly = single && Boolean(setup.profile?.published)
  editOnlyRef.current = editOnly
  const steps = partnerProgress(setup, studioBookingOpen)
  const offered = categories.flatMap((c) => partnerTemplatesByCategory(c, studioBookingOpen || spa))
  const at = Math.max(0, steps.findIndex((x) => x.screen === step))
  const left = partnerProgressText(steps)
  const waiting = setup.profile?.review_status === "pending"
  const unfinished = steps.find((x) => x.key !== "submit" && !x.done)
  const avatar = imageUrl(setup.profile?.avatar_path, "avatars")
  // The next part of the wizard after this one, whatever parts this partner has.
  const after = (screen: number) => steps.find((x) => x.screen > screen)?.screen ?? 5
  const bedCount = Number(beds)
  const bedsOk = Number.isInteger(bedCount) && bedCount >= 1 && bedCount <= MAX_SPA_BEDS
  // Saving step 0. A new spa is created as a partner first, then told it is a spa.
  const saveFirstStep = async () => {
    const spaProfile = spa ? { kind: "spa", displayName: spaName.trim(), studioAddress: studio.trim(), homeService: false } : { kind: "artist" }
    if (setup.profile) return void mutate("save_partner_profile", { p_profile: { categories, city, district, title, ...spaProfile } }, 1)
    if (await mutate("create_partner", { p_categories: categories, p_city: city, p_district: district, p_title: title })) void mutate("save_partner_profile", { p_profile: spaProfile }, 1)
  }
  // Opening a service starts at its top; saving it comes back to it in the list.
  const openService = (id: string) => {
    setEditing(id)
    setPrices({ ...(setup.services.find((s) => s.template_id === id)?.prices ?? {}) })
    setNotes({ ...(setup.services.find((s) => s.template_id === id)?.notes ?? {}) })
    scroller.current?.scrollTo({ y: 0, animated: false })
  }
  const backToList = (id: string | null) => {
    setEditing(null)
    setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, (id ? cardY.current[id] ?? 0 : 0) - 12), animated: true }), 60)
  }
  return <ScrollView ref={scroller} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" style={{ backgroundColor: colors.canvas }} contentContainerStyle={{ padding: gutter, paddingBottom: 80, gap: 18 }}>
    {editOnly ? (
      <Txt v="h2">{EDIT_TITLE[step] ?? steps[at].label}</Txt>
    ) : (
      <View style={{ gap: 10 }}>
        <Txt v="meta" color={colors.muted}>Bước {at + 1}/{steps.length}{setup.profile && left ? ` · ${left}` : ""}</Txt>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {steps.map((x, i) => (
            <Press key={x.key} accessibilityRole="button" accessibilityLabel={`Bước ${i + 1}: ${x.label}${x.done ? ", đã xong" : ""}`} disabled={busy || (!setup.profile && i > 0)} onPress={() => { setStep(x.screen); setEditing(null) }} style={{ flex: 1, paddingVertical: 8 }}>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: i === at || x.done ? colors.accent : colors.line, opacity: i === at || !x.done ? 1 : 0.35 }} />
            </Press>
          ))}
        </View>
        <Txt v="h2">{EXTRA_TITLE[step] && steps[at].screen !== step ? EXTRA_TITLE[step] : steps[at].label}</Txt>
      </View>
    )}
    {error && <Txt color={colors.danger}>{error}</Txt>}
    {step === 0 && <>
      {editOnly || firstPart === "what" ? <>
      <Txt w={700}>Bạn là</Txt>
      <Choice label={`${!spa ? "✓ " : ""}${SPA.artistKind} · ${SPA.artistKindText}`} active={!spa} disabled={busy} onPress={() => setKind("artist")} />
      <Choice label={`${spa ? "✓ " : ""}${SPA.partnerKind} · ${SPA.partnerKindText}`} active={spa} disabled={busy} onPress={() => { setKind("spa"); setCategories((s) => s.filter((c) => (SPA_CATEGORIES as readonly string[]).includes(c))) }} />
      {spa && <Field label="Tên spa" value={spaName} onChange={setSpaName} />}
      <Txt color={colors.inkSoft}>Chọn đúng các {spa ? "dịch vụ" : "nghề"} bạn cung cấp. Bỏ {spa ? "dịch vụ" : "nghề"} sẽ tạm ẩn các gói thuộc nhóm đó.</Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{CATEGORIES.filter((c) => !spa || (SPA_CATEGORIES as readonly string[]).includes(c.id)).map((c) => <Choice key={c.id} label={c.label + (c.vertical === "model" ? " · sắp mở" : "")} disabled={busy || c.vertical === "model"} active={categories.includes(c.id)} onPress={() => setCategories((s) => s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id])} />)}</View>
      </> : null}
      {!editOnly && firstPart === "what" ? <Button full label="Tiếp tục" disabled={!categories.length || (spa && spaName.trim().length < 2)} onPress={() => setFirstPart("where")} /> : <>
      {!editOnly ? <Press accessibilityRole="button" onPress={() => setFirstPart("what")} style={{ alignSelf: "flex-start", minHeight: 36, justifyContent: "center" }}><Txt v="meta" w={600} color={colors.accentDark}>‹ Đổi {spa ? "dịch vụ" : "nghề"}</Txt></Press> : null}
      <Field label="Dòng giới thiệu" value={title} onChange={setTitle} />
      <Txt w={700}>Thành phố</Txt><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{CITIES.map((c) => <Choice key={c} label={c} active={city === c} onPress={() => { setCity(c); if (!districtsOf(c).includes(district)) setDistrict("") }} />)}</View>
      <Txt w={700}>{spa ? "Phường / xã của spa" : "Phường / xã nơi bạn làm"}</Txt><WardPicker city={city} value={district} onChange={(choice) => { setCity(choice.city); setDistrict(choice.district) }} />
      {spa && <Field label="Số nhà, tên đường" value={studio} onChange={setStudio} />}
      <Button full label={editOnly ? "Lưu" : "Lưu & chọn dịch vụ"} busy={busy} disabled={!categories.length || title.trim().length < 3 || !districtsOf(city).includes(district) || (spa && (spaName.trim().length < 2 || studio.trim().length < 5))} onPress={() => void saveFirstStep()} />
      </>}
    </>}
    {step === 1 && <>
      <Txt color={colors.inkSoft}>{PRICE_LEVEL_NOTE} Chỉ bật những gói bạn thực hiện được.</Txt>
      {!tpl ? offered.map((t) => {
        const service = setup.services.find((s) => s.template_id === t.id)
        // What they offer, at what price, without opening each one.
        const chosen = t.variants.filter((v) => service?.prices[v.id] !== undefined)
        return (
          <View key={t.id} onLayout={(e) => { cardY.current[t.id] = e.nativeEvent.layout.y }} style={{ padding: 14, gap: 8, backgroundColor: colors.surface, borderRadius: radius.md }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Txt w={700} style={{ flex: 1 }}>{t.name}</Txt>
              {t.addon ? <Txt v="meta" color={colors.muted}>Đặt kèm</Txt> : null}
              {service && !service.active ? <Txt v="meta" color={colors.warning}>Đang ẩn</Txt> : null}
            </View>
            {chosen.length ? (
              <View style={{ gap: 4 }}>
                {chosen.map((v) => {
                  const price = service!.prices[v.id]
                  const level = tierLabels(v)[v.tiers.indexOf(price)]
                  return (
                    <View key={v.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                      <Txt v="meta" color={colors.inkSoft} style={{ flex: 1 }}>✓ {v.label}</Txt>
                      <Txt v="meta" w={600}>{level ? `${level} · ` : ""}{formatPrice(price)}{perUnitSuffix(v)}</Txt>
                    </View>
                  )
                })}
              </View>
            ) : (
              <Txt v="meta" color={colors.muted}>Chưa chọn gói nào</Txt>
            )}
            <Button label={chosen.length ? "Sửa gói & giá" : "Chọn gói & giá"} variant="secondary" onPress={() => openService(t.id)} />
            {service && <Button label={service.active ? "Tạm ẩn dịch vụ" : "Bật dịch vụ"} variant="ghost" busy={busy} onPress={() => void mutate("save_pro_service", { p_template: t.id, p_prices: service.prices, p_active: !service.active })} />}
          </View>
        )
      }) : <>
        <Txt v="h2">{tpl.name}</Txt><Txt>{tpl.description}</Txt><Txt>{tpl.includes.join(" · ")}</Txt>{tpl.addon && <Txt v="meta" color={colors.inkSoft}>Khách chọn thêm khi đặt dịch vụ chính, không đặt riêng.</Txt>}
        {tpl.variants.map((v) => <View key={v.id} style={{ gap: 10, padding: 14, borderWidth: hairline, borderColor: colors.line, borderRadius: radius.md }}><Choice label={`${prices[v.id] !== undefined ? "✓" : "+"} ${v.label}`} active={prices[v.id] !== undefined} onPress={() => setPrices((p) => { const next = { ...p }; if (next[v.id] !== undefined) delete next[v.id]; else next[v.id] = v.tiers[0]; return next })} /><Txt v="meta">{v.durationMin} phút{v.unit ? ` · giá mỗi ${v.unit}` : v.perPerson ? v.durationRule === "fixed" ? " / nhóm" : " / người" : ""}{v.sessions ? ` · ${v.sessions} buổi` : ""} {v.deliverable ?? tpl.deliverable}{v.revisions ? ` · ${v.revisions} lượt sửa` : ""}{v.followupDays ? ` · dặm trong ${v.followupDays} ngày` : ""}</Txt>{prices[v.id] !== undefined && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{v.tiers.map((n, i) => <Choice key={n} label={`${tierLabels(v)[i]} ${formatPrice(n)}${perUnitSuffix(v)}`} active={prices[v.id] === n} onPress={() => setPrices((p) => ({ ...p, [v.id]: n }))} />)}</View>}{prices[v.id] !== undefined && allowsPackageNote(tpl) ? <PackageNote value={notes[v.id] ?? ""} onChange={(text) => setNotes((m) => ({ ...m, [v.id]: text }))} fallback={tpl.includes.join(", ")} /> : null}</View>)}
        <Button label="Lưu gói & giá" busy={busy} disabled={!Object.keys(prices).length} onPress={async () => { if (await mutate("save_pro_service", { p_template: tpl.id, p_prices: prices, p_active: true, ...(allowsPackageNote(tpl) ? { p_notes: Object.fromEntries(Object.keys(prices).map((id) => [id, (notes[id] ?? "").trim()])) } : {}) })) backToList(tpl.id) }} />
        <Button label="Về danh sách dịch vụ" variant="ghost" onPress={() => backToList(tpl.id)} />
      </>}
      {editOnly ? null : <Button label={spa ? "Tiếp tục: giường và tiện nghi" : "Tiếp tục: giờ làm"} disabled={!setup.services.some((x) => x.active)} onPress={() => { setEditing(null); setStep(after(1)) }} />}
    </>}
    {step === 2 && spa && <>
      <Txt color={colors.inkSoft}>Khách đến spa của bạn: {[studio, district, city].filter(Boolean).join(", ")}. Đổi địa chỉ ở bước 1.</Txt>
      <Field label={`Số giường làm cùng lúc (1–${MAX_SPA_BEDS})`} value={beds} onChange={setBeds} numeric />
      <Txt v="meta" color={colors.muted}>Mỗi giường nhận một khách tại một thời điểm. Ít nhân viên hơn số giường thì ghi theo số nhân viên.</Txt>
      <Txt w={700}>Tiện nghi</Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{SPA_AMENITIES.map((a) => <Choice key={a.id} label={`${amenities.includes(a.id) ? "✓ " : ""}${a.label}`} active={amenities.includes(a.id)} onPress={() => setAmenities((s) => (s.includes(a.id) ? s.filter((x) => x !== a.id) : [...s, a.id]))} />)}</View>
      <Field label="Giới thiệu spa" value={bio} onChange={setBio} multiline />
      <Button full label={editOnly ? "Lưu" : "Lưu & chọn giờ mở cửa"} busy={busy} disabled={!bedsOk || !studio.trim()} onPress={() => void mutate("save_partner_profile", { p_profile: { kind: "spa", homeService: false, studioAddress: studio, beds: bedCount, amenities, bio } }, 3)} />
    </>}
    {step === 2 && !spa && <>
      {studioBookingOpen ? <Choice label={home ? "✓ Nhận tại nhà / địa điểm khách" : "Nhận tại nhà / địa điểm khách"} active={home} onPress={() => setHome(!home)} /> : <Txt>Bạn đến nhà khách hoặc nơi khách chọn.</Txt>}
      <Field label="Bạn đi xa tối đa (1–30 km)" value={radiusKm} onChange={setRadiusKm} numeric />
      {studioBookingOpen && <Field label="Địa chỉ studio (nếu có)" value={studio} onChange={setStudio} />}
      <Field label="Giới thiệu" value={bio} onChange={setBio} multiline />
      <Field label="Thiết bị / vật tư bạn sử dụng" value={equipment} onChange={setEquipment} />
      <Button full label={editOnly ? "Lưu" : "Lưu & tiếp tục"} busy={busy} disabled={(!home && !studio.trim()) || !Number.isFinite(Number(radiusKm)) || Number(radiusKm) < 1 || Number(radiusKm) > 30} onPress={() => void mutate("save_partner_profile", { p_profile: { homeService: !studioBookingOpen || home, studioAddress: studio, maxTravelKm: Number(radiusKm), bio, equipment } }, 3)} />
    </>}
    {step === 3 && <>
      <Txt color={colors.inkSoft}>Khách chỉ thấy giờ trống trong khung này. Ngày nghỉ lẻ báo ở tab Lịch.</Txt>
      {!hours.length && <Button label="Dùng giờ gợi ý T2–T7, 9:00–19:00" variant="secondary" onPress={() => setHours(DEFAULT_WORKING_WINDOWS.map((h) => ({ weekday: h.weekday, start: timeLabel(h.startMin), end: timeLabel(h.endMin) })))} />}
      {!perDay && sameEveryDay(hours) ? <>
        <Txt w={700}>Ngày làm</Txt>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = hours.some((h) => h.weekday === d)
            const name = d === 0 ? "CN" : `T${d + 1}`
            return <Press key={d} haptic="select" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={d === 0 ? "Chủ nhật" : `Thứ ${d + 1}`} onPress={() => setHours((s) => on ? s.filter((w) => w.weekday !== d) : [...s, { start: s[0]?.start ?? "09:00", end: s[0]?.end ?? "19:00", weekday: d }])} style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: on ? colors.accent : colors.surface }}><Txt v="meta" w={700} color={on ? colors.surface : colors.inkSoft}>{name}</Txt></Press>
          })}
        </View>
        {hours.length ? <>
          <Txt w={700}>Giờ làm</Txt>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}><TimeField label="Từ" value={hours[0].start} onChange={(x) => setHours((s) => s.map((w) => ({ ...w, start: x })))} /></View>
            <View style={{ flex: 1 }}><TimeField allowEndOfDay label="Đến" value={hours[0].end} onChange={(x) => setHours((s) => s.map((w) => ({ ...w, end: x })))} /></View>
          </View>
          <Press accessibilityRole="button" onPress={() => setPerDay(true)} style={{ alignSelf: "flex-start", minHeight: 40, justifyContent: "center" }}><Txt v="meta" w={600} color={colors.accentDark}>Mỗi ngày một giờ khác, hoặc nghỉ trưa</Txt></Press>
        </> : null}
      </> : <>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 16 }}>
        {[1, 2, 3, 4, 5, 6, 0].map((d, row) => {
          const own = hours.map((h, i) => ({ h, i })).filter((x) => x.h.weekday === d)
          return (
            <View key={d} style={{ paddingVertical: 12, gap: 8, borderTopWidth: row ? hairline : 0, borderTopColor: colors.line }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Txt w={700}>{d === 0 ? "Chủ nhật" : `Thứ ${d + 1}`}</Txt>
                {own.length ? (
                  <Press accessibilityRole="button" accessibilityLabel={`Nghỉ ${d === 0 ? "Chủ nhật" : `Thứ ${d + 1}`}`} onPress={() => setHours((s) => s.filter((w) => w.weekday !== d))} style={{ minHeight: 36, paddingHorizontal: 10, justifyContent: "center" }}><Txt v="meta" w={600} color={colors.muted}>Nghỉ ngày này</Txt></Press>
                ) : (
                  <Press accessibilityRole="button" accessibilityLabel={`Làm ${d === 0 ? "Chủ nhật" : `Thứ ${d + 1}`}`} onPress={() => setHours((s) => [...s, { ...(s[0] ?? { start: "09:00", end: "19:00" }), weekday: d }])} style={{ minHeight: 36, paddingHorizontal: 10, justifyContent: "center" }}><Txt v="meta" w={700} color={colors.accentDark}>Nghỉ · Bấm để làm</Txt></Press>
                )}
              </View>
              {own.map(({ h, i }) => (
                <View key={i} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
                  <View style={{ flex: 1 }}><TimeField label="Từ" value={h.start} onChange={(x) => setHours((s) => s.map((w, n) => n === i ? { ...w, start: x } : w))} /></View>
                  <View style={{ flex: 1 }}><TimeField allowEndOfDay label="Đến" value={h.end} onChange={(x) => setHours((s) => s.map((w, n) => n === i ? { ...w, end: x } : w))} /></View>
                  {own.length > 1 ? <Press accessibilityLabel="Bỏ khoảng giờ này" onPress={() => setHours((s) => s.filter((_, n) => n !== i))} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center" }}><Txt v="lead" color={colors.muted}>✕</Txt></Press> : null}
                </View>
              ))}
              {own.length === 1 ? <Press accessibilityRole="button" accessibilityLabel="Chia ngày thành hai ca, nghỉ trưa ở giữa" onPress={() => setHours((s) => [...s.filter((w) => w.weekday !== d), { weekday: d, start: own[0].h.start, end: "12:00" }, { weekday: d, start: "14:00", end: own[0].h.end }])} style={{ alignSelf: "flex-start", minHeight: 32, justifyContent: "center" }}><Txt v="meta" w={600} color={colors.accentDark}>+ Nghỉ trưa (chia hai ca)</Txt></Press> : null}
            </View>
          )
        })}
      </View>
      {hours.some((h) => h.weekday === 1) && <Button label="Áp giờ Thứ 2 cho Thứ 3 – Thứ 7" variant="ghost" onPress={() => setHours((s) => { const mon = s.filter((w) => w.weekday === 1); return [...s.filter((w) => w.weekday === 0 || w.weekday === 1), ...[2, 3, 4, 5, 6].flatMap((d) => mon.map((w) => ({ ...w, weekday: d })))] })} />}
      </>}
      <Button full label={editOnly ? "Lưu giờ làm" : "Lưu & tiếp tục"} busy={busy} disabled={!hours.length || hours.some((h) => !/^\d{2}:\d{2}$/.test(h.start) || !/^\d{2}:\d{2}$/.test(h.end) || !Number.isFinite(minutes(h.start)) || !Number.isFinite(minutes(h.end)) || minutes(h.start) >= minutes(h.end))} onPress={() => void mutate("confirm_partner_hours", { p_windows: hours.map((h) => ({ weekday: h.weekday, startMin: minutes(h.start), endMin: minutes(h.end) })) }, 4)} />
    </>}
    {step === 4 && <>
      <View style={{ alignItems: "center", gap: 12, paddingVertical: 8 }}>
        {avatar
          ? <Image source={{ uri: avatar }} accessibilityLabel="Ảnh đại diện của bạn" contentFit="cover" style={{ width: 132, height: 132, borderRadius: 66, backgroundColor: colors.subtle }} />
          : <View style={{ width: 132, height: 132, borderRadius: 66, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentSoft }}><Icon name="person" size={52} color={colors.accent} /></View>}
        <Txt color={colors.inkSoft} style={{ textAlign: "center" }}>{spa ? "Ảnh mặt tiền hoặc không gian spa, để khách nhận ra khi tới." : "Ảnh rõ mặt giúp khách yên tâm khi mở cửa cho người lạ."}</Txt>
      </View>
      <Button full label={avatar ? "Đổi ảnh" : "Chọn ảnh từ máy"} variant={avatar ? "secondary" : "primary"} busy={busy} onPress={() => void pickAvatar(false)} />
      <Button full label="Chụp ảnh mới" variant="ghost" disabled={busy} onPress={() => void pickAvatar(true)} />
      <View style={{ gap: 6, padding: 14, backgroundColor: colors.surface, borderRadius: radius.md }}>
        <Txt w={700}>Ảnh tác phẩm (không bắt buộc)</Txt>
        <Txt v="meta" color={colors.inkSoft}>{setup.workCount ? `Bạn đã đăng ${setup.workCount} tác phẩm.` : "Khách thường xem ảnh việc bạn đã làm trước khi chọn. Đăng bây giờ hoặc để sau đều được."}</Txt>
        <Button label="Đăng tác phẩm" variant="ghost" size="sm" onPress={() => router.push("/studio/dang")} />
      </View>
      {editOnly ? null : <Button full label="Tiếp tục: gửi duyệt" disabled={busy || !avatar} onPress={() => setStep(5)} />}
    </>}
    {step === 5 && <>
      {waiting ? <View accessibilityRole="alert" style={{ backgroundColor: colors.accentSoft, borderRadius: radius.md, padding: 14, gap: 4 }}>
        <Txt w={700} color={colors.accentDark}>Đã gửi hồ sơ, đang chờ duyệt</Txt>
        <Txt v="meta" color={colors.inkSoft}>Bạn không cần làm gì thêm. Có kết quả, 360đẹp sẽ báo cho bạn trong app.</Txt>
      </View> : <Txt w={700}>{setup.profile?.published ? "Hồ sơ đang hiển thị" : "Kiểm tra & gửi duyệt"}</Txt>}
      {setup.profile?.published && !setup.profile.accepting_jobs && <Txt color={colors.warning}>Bạn đang tạm nghỉ nhận khách. Bật “Nhận lịch mới” ở Hôm nay khi sẵn sàng.</Txt>}
      {setup.profile?.review_note && <Txt color={colors.warning}>{setup.profile.review_note}</Txt>}
      {steps.filter((s) => s.key !== "submit").map((s) => <Choice key={s.key} label={`${s.done ? "✓" : "Còn thiếu:"} ${s.label}`} active={s.done} onPress={() => setStep(s.screen)} />)}
      {setup.profile && !setup.profile.published && !waiting ? <Field label="Giới thiệu (viết sẵn, sửa theo ý bạn)" value={bio} onChange={setBio} multiline /> : null}
      {/* Identity is asked before the profile is shown once it opens (lib/launch.ts on the web); the check itself runs on the web. */}
      {IDENTITY_VERIFICATION_OPEN && <Choice
        label={setup.profile?.identity_status === "verified" ? "✓ Xác minh danh tính" : setup.profile?.identity_status === "pending" ? "Xác minh danh tính: đang chờ duyệt" : "Còn thiếu: Xác minh danh tính (CCCD + ảnh cầm CCCD)"}
        active={setup.profile?.identity_status === "verified"}
        onPress={() => void WebBrowser.openBrowserAsync(webLink("/studio/verify"))}
      />}
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, padding: 14, gap: 6 }}>
        <Txt w={700}>Phí và tiền, ngắn gọn</Txt>
        <Txt v="meta" color={colors.inkSoft}>• Khách trả bạn sau khi làm xong. Bạn giữ phần lớn, chuyển lại 360đẹp {Math.round(POLICY.commissionRate * 100)}% giá dịch vụ.</Txt>
        <Txt v="meta" color={colors.inkSoft}>• Phí trừ vào ví khi bạn bấm Hoàn thành. Ví âm thì chuyển phí trước khi nhận đơn mới.</Txt>
        <Txt v="meta" color={colors.inkSoft}>• Khách huỷ trước giờ hẹn không mất phí; bạn nên huỷ sớm nếu bận.</Txt>
        <Button label="Ví và tài khoản nhận tiền" icon="wallet" variant="ghost" size="sm" onPress={() => router.push("/vi")} />
      </View>
      <Button label="Đọc chính sách phí, nhận việc & hủy lịch" variant="ghost" onPress={() => void WebBrowser.openBrowserAsync(webLink("/chinh-sach"))} />
      <Button label="Đọc Quy chế: dịch vụ bị cấm" variant="ghost" onPress={() => void WebBrowser.openBrowserAsync(webLink("/quy-che#bi-cam"))} />
      {waiting ? null : <>
        <Agree label={`Tôi đồng ý chính sách và Quy chế. ${PARTNER_PLEDGE}`} checked={agree} onPress={() => setAgree(!agree)} />
        {unfinished || !agree ? <Txt v="meta" color={colors.inkSoft}>{unfinished ? `Còn thiếu: ${unfinished.label}.` : "Tích ô đồng ý ở trên để gửi."}</Txt> : null}
        <Button full label="Gửi hồ sơ để duyệt" busy={busy} disabled={!agree || Boolean(unfinished)} onPress={() => void submit()} />
      </>}
      {setup.profile?.published && <Button label="Tạm ẩn hồ sơ" variant="secondary" busy={busy} onPress={() => void hideProfile()} />}
      <Button label="Về Studio" variant="secondary" onPress={() => router.replace("/studio")} />
    </>}
  </ScrollView>
}
const EDIT_TITLE: Record<number, string> = { 0: "Hồ sơ của bạn", 1: "Dịch vụ và bảng giá", 2: "Khu vực phục vụ", 3: "Giờ làm việc", 4: "Ảnh đại diện" }
/** A part this partner's wizard skips, opened from a link. */
const EXTRA_TITLE: Record<number, string> = { 2: "Nơi phục vụ" }
/** One window a day, the same on every working day: the short form can show it. */
function sameEveryDay(hours: { weekday: number; start: string; end: string }[]) {
  return new Set(hours.map((h) => h.weekday)).size === hours.length && new Set(hours.map((h) => `${h.start}-${h.end}`)).size <= 1
}
function timeLabel(m: number) { return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` }
function minutes(s: string) { const [h, m] = s.split(":").map(Number); return h >= 0 && h <= 24 && m >= 0 && m < 60 && (h < 24 || m === 0) ? h * 60 + m : NaN }
function PackageNote({ value, onChange, fallback }: { value: string; onChange: (s: string) => void; fallback: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt v="meta" w={600}>Gói của bạn có gì (không bắt buộc)</Txt>
      <TextInput
        accessibilityLabel="Gói của bạn có gì"
        value={value}
        onChangeText={onChange}
        maxLength={PACKAGE_NOTE_MAX}
        multiline
        placeholder={`Để trống thì khách thấy: ${fallback}`}
        placeholderTextColor={colors.muted}
        style={{ fontSize: 17, minHeight: 64, padding: 12, borderRadius: radius.md, borderWidth: hairline, borderColor: colors.line, color: colors.ink, fontFamily: fonts[400], backgroundColor: colors.surface, textAlignVertical: "top" }}
      />
      <Txt v="meta" color={colors.muted}>Vd: loại mi, dặm lại trong tiệc, phụ kiện tóc. Không ghi số điện thoại hay link. {value.length}/{PACKAGE_NOTE_MAX}</Txt>
    </View>
  )
}

function Field({ label, value, onChange, numeric, multiline }: { label: string; value: string; onChange: (s: string) => void; numeric?: boolean; multiline?: boolean }) { return <View style={{ gap: 6 }}><Txt v="meta" w={600}>{label}</Txt><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} keyboardType={numeric ? "numeric" : "default"} multiline={multiline} style={{ fontSize: 17, minHeight: 48, padding: 12, borderRadius: radius.md, borderWidth: hairline, borderColor: colors.line, color: colors.ink, fontFamily: fonts[400], backgroundColor: colors.surface }} /></View> }
function Choice({ label, active, disabled, onPress }: { label: string; active?: boolean; disabled?: boolean; onPress: () => void }) { return <Press accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={onPress} style={{ minHeight: 44, justifyContent: "center", padding: 12, borderWidth: hairline, borderColor: active ? colors.accent : colors.line, backgroundColor: active ? colors.accentSoft : colors.surface, borderRadius: radius.md }}><Txt v="meta" color={active ? colors.accent : colors.ink}>{label}</Txt></Press> }
function Agree({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) { return <Press accessibilityLabel={label} accessibilityRole="checkbox" accessibilityState={{ checked }} haptic="select" onPress={onPress} style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 44, padding: 14, backgroundColor: colors.surface, borderRadius: radius.md }}><View style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: checked ? colors.accent : colors.muted, backgroundColor: checked ? colors.accent : colors.surface, alignItems: "center", justifyContent: "center" }}>{checked ? <Txt v="meta" w={700} color={colors.surface}>✓</Txt> : null}</View><Txt v="meta" style={{ flex: 1 }}>{label}</Txt></Press> }
