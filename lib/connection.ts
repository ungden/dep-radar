/**
 * How a connection between a customer and a freelancer opens and closes: the
 * rules the database enforces (supabase/migrations/20260925100000-100300),
 * written once here so the web and the app say the same thing. Pure: every
 * function takes "now" rather than reading the clock.
 */

/** Both sides may review during this window. Customer reviews publish on submit. */
export const REVIEW_WINDOW_DAYS = 14
/** How long after the booked end a forgotten job completes on its own. */
export const AUTO_COMPLETE_HOURS = 24
/** From when after the start a customer may report that the freelancer did not come. */
export const NO_SHOW_AFTER_MIN = 15
const HOUR = 3_600_000
const DAY = 24 * HOUR

export const vnTime = (d: Date) => {
  const vn = new Date(d.getTime() + 7 * HOUR)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(vn.getUTCHours())}:${p(vn.getUTCMinutes())} ${p(vn.getUTCDate())}/${p(vn.getUTCMonth() + 1)}`
}

/** From the thread's computed `chat_status`: see 20260926100000_match_then_chat.sql. */
export type ChatStatus = "waiting" | "open" | "closed"

export interface ChatState {
  open: boolean
  /** Shown instead of the composer when the chat is not open. */
  note?: string
}

/**
 * Chat exists only around a live match: it opens when the freelancer accepts
 * the booking (or takes the request) and ends with the job.
 */
export function chatState(status: ChatStatus | null | undefined): ChatState {
  if (status === "open") return { open: true }
  if (status === "waiting") return { open: false, note: "Nhắn tin mở khi người làm nhận lịch." }
  return { open: false, note: "Lịch hẹn đã kết thúc nên cuộc trò chuyện đã đóng. Cần gì thêm, hãy đặt lịch mới hoặc liên hệ hỗ trợ." }
}

/** Whether a booking in this status has a chat to open. */
export const bookingChatOpen = (status: string) => status === "confirmed" || status === "in_progress"

/**
 * Memo on the bank transfer that pays a freelancer's fee, matched by the bank
 * webhook. Prefix and code written together: SePay's payment codes are 2-5
 * letters plus a suffix, no space ("DEP" is registered there for 360dep).
 */
export const payMemo = (payCode: string) => `DEP${payCode}`

export interface ReviewWindow {
  open: boolean
  daysLeft: number
}

export function reviewWindow(completedAt: string | null | undefined, now: Date): ReviewWindow {
  if (!completedAt) return { open: false, daysLeft: 0 }
  const left = new Date(completedAt).getTime() + REVIEW_WINDOW_DAYS * DAY - now.getTime()
  // Whole days left, never more than the window itself ("còn 14 ngày" on day one).
  return { open: left > 0, daysLeft: Math.min(REVIEW_WINDOW_DAYS, Math.max(0, Math.ceil(left / DAY))) }
}

export const CUSTOMER_REVIEW_NOTICE =
  "Đánh giá của bạn sẽ hiện công khai trên hồ sơ người làm ngay khi gửi. Sau khi đăng, bạn không thể sửa hoặc xoá."
export const SAVED_REVIEW_NOTICE =
  "Đã nhận đánh giá. Mở lại chi tiết lịch để kiểm tra trạng thái đăng."
export const PARTNER_REVIEW_NOTICE =
  "Nhận xét về khách không hiện công khai. Chỉ khách và người làm có lịch với khách mới xem được sau khi hệ thống mở quyền xem."

/** Customer actions on a confirmed job, by the clock. */
export function customerJobActions(input: { status: string; startsAt: Date; endsAt: Date; startedAt?: string | null; firstLineMinutes?: number }, now: Date) {
  const active = input.status === "confirmed" || input.status === "in_progress"
  const t = now.getTime()
  const start = input.startsAt.getTime()
  const end = input.endsAt.getTime()
  const actual = Date.parse(input.startedAt ?? "")
  // A no-show is reported on the parent row. Auto-completion covers the whole cart.
  const reportUntil = (input.firstLineMinutes ? start + input.firstLineMinutes * 60_000 : end) + AUTO_COMPLETE_HOURS * HOUR
  return {
    confirmDone: active && t >= input.startsAt.getTime(),
    // Not once the freelancer pressed "Bắt đầu": they say they are there.
    reportNoShow:
      input.status === "confirmed" && t >= input.startsAt.getTime() + NO_SHOW_AFTER_MIN * 60_000 && t <= reportUntil,
    // The cron may run later or hold a booking with an open dispute.
    autoCompleteAt: input.status === "in_progress" && Number.isFinite(actual)
      ? new Date(end + Math.max(0, actual - start) + AUTO_COMPLETE_HOURS * HOUR)
      : null,
  }
}

/** Ratings show as a number only from this many reviews; before, "Mới". */
export const MIN_REVIEWS_FOR_AVERAGE = 3
export const showsAverage = (count: number) => count >= MIN_REVIEWS_FOR_AVERAGE
