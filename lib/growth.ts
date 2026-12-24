import type { PartnerStepKey } from "./partner"

/**
 * The booking funnel, in order. Each step is counted once per random visit id:
 * no account, address or device goes with it (marketplace_metrics, kept 30 days).
 */
export type MarketplaceStep = "service_viewed" | "opened" | "slot_chosen" | "login" | "confirmation" | "failed" | "created"

/** What support_growth() (20261224110000) returns to the staff. */
export interface GrowthReport {
  steps: Partial<Record<MarketplaceStep, number>>
  /** Bookings by the day they were made. `requests`: posted for any Artist to take. */
  visits: { created: number; accepted: number; completed: number; requests: number }
  partners: { created: number; services: number; ready: number; submitted: number; live: number }
  live: number
  stuck: StuckPartner[]
}

export interface StuckPartner {
  id: string
  name: string
  phone: string | null
  city: string
  district: string
  kind: string
  published: boolean
  created_at: string
  last_sign_in_at: string | null
  missing: PartnerStepKey[]
  review_status: string
  review_note: string | null
  reminders: number
}

const MISSING: Record<string, string> = { services: "dịch vụ và giá", place: "nơi phục vụ", hours: "giờ làm", photo: "ảnh đại diện" }

export const missingText = (steps: readonly string[]) => steps.map((s) => MISSING[s] ?? s).join(", ")

/** Where a partner stands, for the person about to call them. */
export function stuckReason(p: Pick<StuckPartner, "missing" | "published" | "review_status">): string {
  if (p.published) return `Đang hiện với khách nhưng thiếu ${missingText(p.missing)}`
  if (p.missing.length) return `Còn thiếu ${missingText(p.missing)}`
  return p.review_status === "changes_requested" ? "Được yêu cầu sửa, chưa gửi lại" : "Đã đủ, chưa bấm gửi duyệt"
}

/**
 * A message for the staff to copy and send themselves. The link opens the web
 * studio, where every step can be done whatever version of the app they have.
 */
export function helpMessage(p: Pick<StuckPartner, "name" | "missing" | "published" | "review_status">, site = "https://www.360dep.vn"): string {
  const hello = `Chào ${p.name}, mình là 360đẹp.`
  const link = `${site}/studio/profile/edit`
  const help = "Cần giúp bước nào thì nhắn lại mình nhé."
  if (p.published) return `${hello} Hồ sơ của bạn đang hiện với khách nhưng chưa có ${missingText(p.missing)}. Bạn thêm ở đây: ${link}. ${help}`
  if (p.missing.length) return `${hello} Hồ sơ của bạn còn thiếu ${missingText(p.missing)} là gửi duyệt được. Bạn làm tiếp ở đây: ${link}. ${help}`
  return `${hello} Hồ sơ của bạn đã đủ thông tin, chỉ còn bấm gửi duyệt ở cuối trang này: ${link}. ${help}`
}

/** "12%" of the step before. Nothing when there was none, or more: staff also book for customers who never opened the screen. */
export const shareOf = (n: number, before: number) => (before > 0 && n <= before ? `${Math.round((n * 100) / before)}%` : "")
