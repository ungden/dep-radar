import { serviceLocationOpen } from "./launch"
import type { ProKind } from "./types"
import { categoryLabel, getTemplate } from "./catalog"
import type { CategoryId, ReviewStatus } from "./types"

/**
 * Opening a partner profile (24/12/2026): only what a first booking needs. The
 * job and area, a price, the hours and a face. Work photos and the introduction
 * help customers choose, so they are suggested, not required.
 *
 * partner_private.missing_steps() answers the same question in the database,
 * for the reminders and the staff list. Change both together.
 */
export type PartnerStepKey = "work" | "services" | "place" | "hours" | "photo" | "submit"

export interface PartnerStep {
  key: PartnerStepKey
  label: string
  done: boolean
  /** The web page. */
  href: string
  /** The part of the app's profile screen (ho-so-doi-tac?step=). */
  screen: number
}

export interface PartnerSetup {
  profile: {
    id: string; slug: string; display_name: string; title: string; bio: string;
    categories: CategoryId[]; city: string; district: string; home_service: boolean;
    studio_address: string | null; max_travel_km: number; equipment: string | null;
    avatar_path: string | null; hours_confirmed: boolean; terms_accepted_at: string | null;
    published: boolean; accepting_jobs: boolean; review_status: ReviewStatus;
    kind?: ProKind; beds?: number; amenities?: string[];
    review_note: string | null; identity_status: string;
  } | null
  services: { template_id: string; active: boolean; prices: Record<string, number>; notes?: Record<string, string> }[]
  hours: { weekday: number; startMin: number; endMin: number }[]
  workCount: number
}

export function partnerProgress(setup: PartnerSetup, studioBookingOpen = false): PartnerStep[] {
  const p = setup.profile
  const spa = p?.kind === "spa"
  const onSite = studioBookingOpen || spa
  const placed = Boolean(p && ((p.home_service && !spa) || (onSite && p.studio_address?.trim())))
  return [
    { key: "work", label: spa ? "Cơ sở" : "Nghề & khu vực", done: Boolean(p?.categories.length), href: "/studio/onboarding", screen: 0 },
    { key: "services", label: "Dịch vụ & giá", done: setup.services.some((s) => s.active && serviceLocationOpen(getTemplate(s.template_id), onSite) && Object.keys(s.prices).length > 0), href: "/studio/services", screen: 1 },
    // A freelancer goes to the customer, so there is nothing to ask. A spa has beds to
    // declare, and anyone whose place is missing has to be told.
    ...(p && (spa || !placed) ? [{ key: "place" as const, label: spa ? "Giường & tiện nghi" : "Nơi phục vụ", done: placed, href: "/studio/profile/edit#noi-phuc-vu", screen: 2 }] : []),
    { key: "hours", label: spa ? "Giờ mở cửa" : "Giờ làm", done: Boolean(p?.hours_confirmed && setup.hours.length), href: "/studio/profile/edit#gio-lam", screen: 3 },
    { key: "photo", label: "Ảnh đại diện", done: Boolean(p?.avatar_path), href: "/studio/profile/edit#anh-dai-dien", screen: 4 },
    { key: "submit", label: "Gửi duyệt", done: p?.review_status === "approved" || p?.review_status === "pending", href: "/studio/profile/edit#mo-ho-so", screen: 5 },
  ]
}

/** What is left, in one line. Empty once the profile has been sent. */
export function partnerProgressText(steps: PartnerStep[]): string {
  const left = steps.filter((s) => !s.done).length
  if (!left || steps.find((s) => s.key === "submit")?.done) return ""
  return left === 1 ? "Chỉ còn bấm gửi duyệt là xong" : `Còn ${left} bước nữa là gửi duyệt xong`
}

const listOf = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} và ${names[names.length - 1]}`)
const jobsOf = (categories: CategoryId[]) => listOf(categories.map((c) => categoryLabel(c).toLowerCase()))

/** A first line under the name, for the partner to keep or change. At most 80 characters, as the database allows. */
export function suggestedTitle(categories: CategoryId[], spa = false): string {
  if (!categories.length) return ""
  const text = `${jobsOf(categories)}${spa ? " tại spa" : " tận nơi"}`
  const title = text.charAt(0).toUpperCase() + text.slice(1)
  return title.length <= 80 ? title : spa ? "Spa chăm sóc sắc đẹp" : "Làm đẹp tận nơi"
}

/** An introduction made only of what the partner has already told us: no years, no praise. */
export function suggestedBio(p: { categories: CategoryId[]; district: string; city: string; kind?: ProKind }): string {
  if (!p.categories.length) return ""
  const area = [p.district, p.city].filter(Boolean).join(", ")
  return p.kind === "spa"
    ? `Spa nhận khách làm ${jobsOf(p.categories)} tại ${area}. Bạn chọn dịch vụ và giờ trống trên 360đẹp, spa xác nhận lịch cho bạn.`
    : `Mình nhận ${jobsOf(p.categories)}, đến tận nơi quanh ${area}. Bạn chọn gói và giờ trống trên 360đẹp, mình xác nhận lịch cho bạn.`
}
