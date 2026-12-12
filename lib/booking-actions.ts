import type { BookingStatus } from "./types"

/** Mirrors start_booking, complete_booking and cancel_booking. The server rechecks on submit. */
export function bookingActions(status: BookingStatus, startsAt: number, now: number) {
  const upcoming = status === "pending" || status === "confirmed"
  return {
    active: upcoming || status === "in_progress",
    canCancel: upcoming && now < startsAt,
    canStart: status === "confirmed" && now >= startsAt - 15 * 60_000,
    canComplete: (status === "confirmed" || status === "in_progress") && now >= startsAt,
  }
}

/** Match dispute_pro_no_show's stored reason, regardless of the localised label. */
export function proDisputeUntil(booking: {
  status: BookingStatus
  cancelReason?: string | null
  cancelledAt?: string | null
}) {
  if (booking.status !== "cancelled" || booking.cancelReason !== "Người làm không đến" || !booking.cancelledAt) return null
  const cancelledAt = Date.parse(booking.cancelledAt)
  return Number.isFinite(cancelledAt) ? cancelledAt + 24 * 3_600_000 : null
}
