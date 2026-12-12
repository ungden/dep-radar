// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BookingPayment } from "@/components/booking-payment"
import { paymentView, watchCheckout, type CheckoutResult } from "@/lib/payments/checkout"
import type { BookingCheckout } from "@/lib/payments/vietqr"

const api = vi.hoisted(() => ({ bookingCheckout: vi.fn(), requestCashout: vi.fn() }))
vi.mock("@/lib/api/marketplace-money", () => api)
const direct: BookingCheckout = { canIssue: false, invoice: null, artistDue: false, refundDue: false, cashout: null }
const invoice = { amount: 90000, account: "123456", bin: "970000", holder: "QA", memo: "DB1234567890ABCDEF", payable: true, expiresAt: "2099-01-01T00:00:00Z", paidAt: null }
const waiting = { ...direct, invoice }
const received = { ...direct, invoice: { ...invoice, paidAt: "2026-12-12T12:00:00Z", payable: false } }
const ok = (data: BookingCheckout): CheckoutResult => ({ ok: true, data })

describe("booking payment", () => {
  const onChange = vi.fn()
  let root: Root
  let host: HTMLDivElement
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    host = document.createElement("div")
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
  })
  const render = async (id = "a") => act(async () => {
    root.render(<BookingPayment key={id} id={id} customer onChange={onChange} />)
  })
  it("keeps disabled checkout hidden and never issues a QR automatically", async () => {
    api.bookingCheckout.mockResolvedValueOnce(ok(direct))
    await render()
    await act(() => vi.advanceTimersByTimeAsync(16000))
    expect(host.innerHTML).toBe("")
    expect(api.bookingCheckout.mock.calls).toEqual([["a"]])
  })
  it("offers a retry on network failure and waits for the customer's explicit choice", async () => {
    api.bookingCheckout.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(ok({ ...direct, canIssue: true }))
    await render()
    expect(host.textContent).toContain("đừng trả thêm")
    await act(async () => host.querySelector("button")!.click())
    expect(api.bookingCheckout).toHaveBeenLastCalledWith("a", "read")
    expect(host.textContent).toContain("Tạo QR")
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })
  it("drops a late result after switching appointments", async () => {
    let finish!: (value: CheckoutResult) => void
    api.bookingCheckout.mockReturnValueOnce(new Promise<CheckoutResult>(resolve => { finish = resolve })).mockResolvedValueOnce(ok(direct))
    await render()
    await render("b")
    await act(async () => finish(ok(waiting)))
    expect(host.innerHTML).toBe("")
    expect(onChange).toHaveBeenLastCalledWith({ id: "b", method: "direct" })
  })
  it("does not let an older poll overwrite a freshly confirmed payment", async () => {
    let finish!: (value: CheckoutResult) => void
    const read = vi.fn().mockResolvedValueOnce(ok(waiting)).mockReturnValueOnce(new Promise<CheckoutResult>(resolve => { finish = resolve }))
    const onData = vi.fn()
    const checkout = watchCheckout({ id: "a", read, active: () => true, onData, onChange, onError: vi.fn() })
    await vi.advanceTimersByTimeAsync(24000)
    expect(read).toHaveBeenCalledTimes(2)
    await checkout.run(async () => ok(received))
    finish(ok(waiting))
    await vi.advanceTimersByTimeAsync(16000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(onData).toHaveBeenLastCalledWith(received)
    expect(onChange).toHaveBeenLastCalledWith({ id: "a", method: "paid", received: 90000 })
    checkout.stop()
  })
  it("pauses background reads while hidden and refreshes on return", async () => {
    let active = true
    const read = vi.fn().mockResolvedValueOnce(ok(waiting)).mockResolvedValueOnce(ok(direct))
    const checkout = watchCheckout({ id: "a", read, active: () => active, onChange, onData: vi.fn(), onError: vi.fn() })
    active = false
    await vi.advanceTimersByTimeAsync(16000)
    expect(read).toHaveBeenCalledTimes(1)
    active = true
    checkout.refresh()
    await vi.advanceTimersByTimeAsync(16000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith({ id: "a", method: "direct" })
    checkout.stop()
  })
  it("detects QR issue on another device, then stops watching after cancellation and disablement", async () => {
    const read = vi.fn().mockResolvedValueOnce(ok({ ...direct, watchQr: true }))
      .mockResolvedValueOnce(ok(waiting)).mockResolvedValueOnce(ok(direct))
    const checkout = watchCheckout({ id: "a", read, active: () => true, onChange, onData: vi.fn(), onError: vi.fn() })
    await vi.advanceTimersByTimeAsync(30000)
    expect(onChange).toHaveBeenLastCalledWith({ id: "a", method: "waiting" })
    await vi.advanceTimersByTimeAsync(60000)
    expect(read).toHaveBeenCalledTimes(3)
    expect(onChange).toHaveBeenLastCalledWith({ id: "a", method: "direct" })
    checkout.stop()
  })
  it("shows the payout hold, missing account and dispute before allowing a request", async () => {
    const after = "2026-12-13T03:00:00Z"
    vi.setSystemTime(Date.parse(after) - 60000)
    api.bookingCheckout.mockResolvedValueOnce(ok({ ...received, payoutState: "hold", payoutAfter: after }))
      .mockResolvedValueOnce(ok({ ...received, payoutState: "bank" }))
      .mockResolvedValueOnce(ok({ ...received, payoutState: "review" }))
      .mockResolvedValueOnce(ok({ ...received, payoutState: "ready", artistDue: true }))
    await act(async () => root.render(<BookingPayment id="a" customer={false} onChange={onChange} />))
    expect(host.textContent).toContain("10:00 13/12 (giờ Việt Nam)")
    expect(host.textContent).not.toContain("Yêu cầu chi")
    await act(() => vi.advanceTimersByTimeAsync(62000))
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/studio/thanh-toan")
    await act(async () => host.querySelector("button")!.click())
    expect(host.textContent).toContain("chờ xử lý báo cáo")
    await act(async () => host.querySelector("button")!.click())
    expect(host.textContent).toContain("Yêu cầu chi về tài khoản đã lưu")
    expect(api.requestCashout).not.toHaveBeenCalled()
  })
  it("subtracts the voucher and keeps payment state scoped to the correct booking", () => {
    const b = { id: "a", status: "confirmed", paymentMethod: "cash", discount: 10000, quote: { total: 100000 } }
    expect(paymentView(b, { id: "a", method: "waiting" })).toEqual({ amount: 90000, unverified: false, waiting: true, online: false })
    expect(paymentView(b, { id: "a", method: "paid" })).toEqual({ amount: 90000, unverified: false, waiting: false, online: true })
    expect(paymentView(b, { id: "b", method: "paid" })).toMatchObject({ online: false, unverified: true })
    expect(paymentView({ ...b, paymentMethod: "online" }, null).amount).toBe(90000)
    expect(paymentView({ ...b, status: "cancelled", discount: 0 }, { id: "a", method: "paid", received: 90000 }).amount).toBe(90000)
  })
})
