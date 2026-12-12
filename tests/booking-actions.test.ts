import { describe, expect, it } from "vitest"
import { bookingActions, proDisputeUntil } from "@/lib/booking-actions"

describe("booking actions on both clients", () => {
  const start = Date.parse("2026-12-12T10:00:00+07:00")
  it("opens start 15 minutes early and never completes early", () => {
    expect(bookingActions("confirmed", start, start - 900001).canStart).toBe(false)
    expect(bookingActions("confirmed", start, start - 900000)).toMatchObject({ canStart: true, canComplete: false })
    expect(bookingActions("pending", start, start - 1).canStart).toBe(false)
    expect(bookingActions("in_progress", start, start - 1)).toEqual({ active: true, canStart: false, canCancel: false, canComplete: false })
  })
  it("keeps a started job live for completion and closes cancellation on time", () => {
    for (const status of ["confirmed", "in_progress"] as const) {
      expect(bookingActions(status, start, start)).toMatchObject({ active: true, canComplete: true, canCancel: false })
    }
    expect(bookingActions("confirmed", start, start - 1).canCancel).toBe(true)
    expect(bookingActions("completed", start, start)).toMatchObject({ active: false, canComplete: false })
  })
  it("uses the database reason and a 24-hour dispute window, independent of UI labels", () => {
    const report = { status: "cancelled", cancelReason: "Người làm không đến", cancelledAt: new Date(start).toISOString() } as const
    expect(proDisputeUntil(report)).toBe(start + 86400000)
    expect(proDisputeUntil({ ...report, cancelReason: "Artist không đến" })).toBeNull()
    expect(proDisputeUntil({ ...report, cancelledAt: null })).toBeNull()
    expect(proDisputeUntil({ ...report, status: "no_show" })).toBeNull()
  })
})
