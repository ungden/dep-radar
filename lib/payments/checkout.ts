import { vnTime } from "../connection"
import type { BookingCheckout } from "./vietqr"

export type CheckoutResult =
  | { ok: true; data: BookingCheckout }
  | { ok: false; error: string; missing?: boolean }

export type PaymentState = { id: string; method: "direct" | "waiting" | "paid"; received?: number }
export type CheckoutProps = { id: string; customer: boolean; onChange: (state: PaymentState) => void }

/** Only one background read at a time. An explicit action supersedes a slow poll. */
export function watchCheckout({
  id, read, active, onData, onError, onChange,
}: {
  id: string
  read: () => Promise<CheckoutResult>
  active: () => boolean
  onData: (data: BookingCheckout) => void
  onError: (error: string) => void
  onChange: CheckoutProps["onChange"]
}) {
  let current = 0
  let stopped = false
  let busy = false
  let interval = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const run = async (request = read) => {
    if (stopped) return
    clearTimeout(timer)
    const token = ++current
    busy = true
    try {
      const result = await request()
      if (stopped || token !== current) return
      if (!result.ok) {
        if (result.missing) {
          interval = 0
          onChange({ id, method: "direct" })
          onError("")
        } else {
          onError(result.error)
        }
        return
      }
      const { invoice } = result.data
      // Partners must see a QR created or cancelled on the customer's device.
      // Disabled checkouts and settled appointments stay idle.
      interval = invoice?.payable ? 8000 : result.data.watchQr ? 30000 : 0
      if (result.data.payoutState === "hold" && result.data.payoutAfter) {
        const remaining = Date.parse(result.data.payoutAfter) - Date.now()
        if (Number.isFinite(remaining)) interval = Math.max(30000, remaining + 1000)
      }
      onChange(invoice?.paidAt
        ? { id, method: "paid", received: invoice.amount }
        : { id, method: invoice ? "waiting" : "direct" })
      onData(result.data)
      onError("")
    } catch {
      if (!stopped && token === current) onError("Mất kết nối. Vui lòng thử lại.")
    } finally {
      if (!stopped && token === current) {
        busy = false
        if (interval) timer = setTimeout(poll, interval)
      }
    }
  }
  function poll() {
    if (stopped || busy) return
    if (active()) void run()
    else if (interval) timer = setTimeout(poll, 30000)
  }
  void run()
  return {
    run,
    refresh() { if (active()) poll() },
    stop() { stopped = true; clearTimeout(timer) },
  }
}

/** The checkout poll may see a transfer before the booking snapshot catches up. */
export function paymentView(booking: {
  id: string; status: string; paymentMethod: string; paidAt?: string | null; quote: { total: number }; discount?: number
}, state: PaymentState | null) {
  const method = state?.id === booking.id ? state.method : null
  const online = booking.paymentMethod === "online" || method === "paid"
  const waiting = !online && !booking.paidAt && method === "waiting"
  const unverified = !method && !online && !booking.paidAt && booking.status !== "pending"
  // Cancellation releases the voucher. Keep displaying the amount actually received.
  const amount = method === "paid" && state?.received != null
    ? state.received : Math.max(0, booking.quote.total - (booking.discount ?? 0))
  return { online, waiting, unverified, amount }
}

export function payoutHint(data: BookingCheckout) {
  switch (data.payoutState) {
    case "hold": {
      const at = new Date(data.payoutAfter ?? "")
      return Number.isFinite(at.getTime())
        ? `Bạn có thể yêu cầu chi từ ${vnTime(at)} (giờ Việt Nam) nếu không còn báo cáo đang xử lý.`
        : "Bạn có thể yêu cầu chi sau 24 giờ kể từ khi hoàn thành nếu không còn báo cáo đang xử lý."
    }
    case "review": return "Khoản chi đang chờ xử lý báo cáo liên quan đến lịch hẹn."
    case "bank": return "Thêm tài khoản ngân hàng của bạn để nhận khoản chi này."
    default: return null
  }
}
