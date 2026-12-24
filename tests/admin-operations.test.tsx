import { renderToStaticMarkup } from "react-dom/server"
import { describe, it, expect, vi } from "vitest"
import { Panels, navigation, type Read } from "@/app/admin/cskh/panels"
import { GET } from "@/app/admin/export/route"

const rpc = vi.hoisted(() => vi.fn())
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ rpc }) }))
vi.mock("@/lib/api/admin", () => ({ isAdmin: async () => true }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

describe("operating staff", () => {
  it("shows navigation for the assigned seat", () => {
    expect(navigation("support").map(([key]) => key)).toEqual(["desk", "cases"])
    expect(navigation("dispatch").map(([key]) => key)).toEqual(["desk", "cases", "dispatch"])
    expect(navigation("finance").map(([key]) => key)).toEqual(["ledger"])
    expect(navigation("admin").map(([key]) => key)).toContain("growth")
    expect(navigation("admin")).toHaveLength(7)
  })

  const render = async (tab: string, result: unknown) => {
    const read: Read = async <T,>() => result as T
    return renderToStaticMarkup(await Panels({ tab, access: { role: "admin", me: "staff" }, params: { tab }, page: 0, read }))
  }

  it("shows invitations only for the matching providers", async () => {
    const job = { id: "test", price: 120000, quantity: 1, status: "open", starts_at: "2026-11-15T08:00:00Z" }
    expect(await render("dispatch", [{ ...job, candidates: [] }])).toContain("Chưa có người phù hợp")
    expect(await render("dispatch", [{ ...job, candidates: [{ id: "a", price: 120000 }] }])).toContain("Mời nhận việc")
  })

  it("distinguishes the held balance from a sent refund", async () => {
    const entry = { id: "test", amount: 250000, paid_at: "2026-11-15T08:00:00Z", due: 250000 }
    expect(await render("ledger", [entry])).toContain("Đã thu, chưa yêu cầu chi")
    expect(await render("ledger", [{ ...entry, kind: "refund", outgoing: 250000, sent_at: entry.paid_at }])).toContain(
      "Đã hoàn khách",
    )
  })

  it("renders a handover form, team and empty dashboard", async () => {
    expect(await render("cases", { team: [], items: [{ id: "a", state: "new", owner_id: "staff" }] })).toContain("bàn giao")
    expect(await render("team", [])).toContain("Cấp quyền")
    expect(await render("insights", { funnel: {}, demand: [], providers: [] })).not.toContain("NaN")
  })

  it("exports one receipt per visit even across page boundaries", async () => {
    const row = {
      visit_id: "root",
      booking_id: "root",
      total: 90000,
      received: 250000,
      receipt: "sepay:one",
      due: 250000,
      payment_method: "online",
    }
    rpc
      .mockResolvedValueOnce({ data: [...Array.from({ length: 499 }, () => ({})), row] })
      .mockResolvedValueOnce({ data: [{ visit_id: "root", booking_id: "child", total: 180000, payment_method: "online" }] })
    const response = await GET(new Request("https://example.org/admin/export?kind=bookings&from=2026-12-01&to=2026-12-13"))
    const csv = await response.text()
    expect(rpc.mock.calls[1][1].p.offset).toBe(500)
    expect(csv).toContain("root,child,")
    expect(csv.match(/sepay:one/g)).toHaveLength(1)
    expect(csv).not.toContain("Tổng khách trả")
  })
})
