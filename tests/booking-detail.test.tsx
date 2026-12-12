// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BookingStatus } from "@/lib/types"
import BookingDetailPage from "@/app/bookings/[id]/page"

const mocks = vi.hoisted(() => ({
  state: {}, now: Date.parse("2026-12-12T10:00:00+07:00"), setBookingStatus: vi.fn(), bookingCheckout: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "a" }), usePathname: () => "/bookings/a", useRouter: () => ({ back: vi.fn() }),
}))
vi.mock("@/lib/clock", () => ({ useNow: () => mocks.now }))
vi.mock("@/lib/store", async original => ({ ...await original<typeof import("@/lib/store")>(), useApp: () => mocks.state }))
vi.mock("@/lib/api/marketplace-money", () => ({ bookingCheckout: mocks.bookingCheckout }))
vi.mock("@/lib/client-actions", () => ({
  actions: { setBookingStatus: mocks.setBookingStatus }, useAct: () => async (fn: () => Promise<void>) => { await fn(); return null },
}))
vi.mock("@/components/fee-due", () => ({ useFeeOwed: () => 0, FeeDueCard: () => null }))
vi.mock("@/components/payout", () => ({ ShowPaymentQr: () => null }))
vi.mock("@/components/report-button", () => ({ ReportButton: () => null }))
vi.mock("@/components/share-booking", () => ({ ShareBooking: () => null }))

let host: HTMLDivElement
let root: Root
const button = (label: string) => [...host.querySelectorAll("button")].find(b => b.textContent?.trim() === label)
async function render(status: BookingStatus, role = "pro") {
  const item = { templateId: "nail-gel", variantId: "hand", quantity: 1, serviceName: "Gel", variantLabel: "Tay", servicePrice: 100000 }
  const booking = {
    ...item, id: "a", proId: "qa", proName: "QA", customerName: "Khách", customerPhone: "0900000000",
    status, createdAt: "2026-12-11T10:00:00Z", confirmedAt: "2026-12-11T11:00:00Z", mine: role === "customer", date: "2026-12-12", time: "10:00", durationMin: 60, atHome: true,
    paymentMethod: "cash", discount: 0, lines: [{ ...item, id: "a" }, { ...item, id: "b", templateId: "nail-design", variantId: "cat-eye", quantity: 10 }],
    quote: { total: 200000, servicePrice: 200000, commission: 40000, payout: 160000, commissionRate: .2, distanceKm: null },
  }
  mocks.state = {
    bookings: [booking], session: { role, proId: "qa" }, works: [], customerReviews: [], reviews: [], vouchers: [], proServices: [], myServices: [],
    pros: [{ id: "qa", name: "QA", published: true }], blockedAccounts: [],
  }
  await act(async () => root.render(<BookingDetailPage />))
}
beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mocks.bookingCheckout.mockResolvedValue({ ok: true, data: { canIssue: false, invoice: null, cashout: null } })
  host = document.createElement("div")
  root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()) })

describe("appointment detail", () => {
  it("starts a confirmed job and still lets the partner finish it after the status changes", async () => {
    await render("confirmed")
    await act(async () => button("Bắt đầu làm")!.click())
    expect(mocks.setBookingStatus).toHaveBeenCalledWith("a", "in_progress")
    await render("in_progress")
    expect(button("Bắt đầu làm")).toBeUndefined()
    await act(async () => button("Đánh dấu hoàn thành")!.click())
    expect(mocks.setBookingStatus).toHaveBeenLastCalledWith("a", "completed")
  })
  it("only offers rebooking once the job has ended and keeps the cart", async () => {
    await render("in_progress", "customer")
    expect(host.textContent).not.toContain("Đặt lại")
    await render("completed", "customer")
    const link = [...host.querySelectorAll("a")].find(a => a.textContent === "Đặt lại")!
    expect(new URL(link.href).searchParams.get("cart")).toBe("nail-gel/hand:1,nail-design/cat-eye:10")
  })
  it("does not prompt for direct collection when the checkout cannot be verified", async () => {
    mocks.bookingCheckout.mockRejectedValueOnce(new Error("offline"))
    await render("confirmed")
    expect(button("Kiểm tra lại")).toBeDefined()
    expect(button("Đã nhận tiền")).toBeUndefined()
    expect(host.textContent).not.toContain("trực tiếp từ khách")
  })
  it("hides the direct receipt when a QR is outstanding, then unlocks work after payment", async () => {
    const invoice = { amount: 200000, payable: true, paidAt: null }
    mocks.bookingCheckout.mockResolvedValueOnce({ ok: true, data: { invoice } })
      .mockResolvedValueOnce({ ok: true, data: { invoice: { ...invoice, paidAt: new Date(mocks.now).toISOString(), payable: false } } })
    await render("confirmed")
    expect(button("Đã nhận tiền")).toBeUndefined()
    expect(button("Bắt đầu làm")!.disabled).toBe(true)
    await act(async () => button("Kiểm tra giao dịch")!.click())
    expect(button("Bắt đầu làm")!.disabled).toBe(false)
    expect(host.textContent).not.toContain("trực tiếp từ khách")
  })
})
