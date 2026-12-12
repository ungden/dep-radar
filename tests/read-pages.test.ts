import { createClient } from "@supabase/supabase-js"
import { describe, expect, it } from "vitest"
import { catalogOrder, readPages } from "@/lib/read-pages"

function fixture(...pages: Response[]) {
  const queries: URLSearchParams[] = []
  const client = createClient("http://localhost", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url) => {
      queries.push(new URL(String(url)).searchParams)
      return pages.shift() ?? Response.json({ message: "unexpected page" }, { status: 400 })
    } },
  })
  const build = () => client.from("prices").select("*").in("pro_id", ["a", "b"])
  return { build, queries }
}
const first = Array.from({ length: 1000 }, (_, i) => ({ pro_id: "a", template_id: "gel", variant_id: String(i).padStart(3, "0") }))

describe("PostgREST catalogue pagination", () => {
  it("keeps the original scope on every request and uses the full primary key", async () => {
    const last = { pro_id: "b", template_id: "gel", variant_id: "hand" }
    const { build, queries } = fixture(Response.json(first), Response.json([last]))
    const result = await readPages(build, catalogOrder.prices)
    expect(result.data).toEqual([...first, last])
    expect(queries).toHaveLength(2)
    for (const params of queries) {
      expect(params.get("pro_id")).toBe("in.(a,b)")
      expect(params.get("order")).toBe("pro_id.asc,template_id.asc,variant_id.asc")
    }
    expect(queries[0].has("or")).toBe(false)
    expect(queries[1].get("or")).toBe('(pro_id.gt."a",and(pro_id.eq."a",template_id.gt."gel"),and(pro_id.eq."a",template_id.eq."gel",variant_id.gt."999"))')
  })

  it("handles exact multiples and respects smaller explicit limits", async () => {
    const full = fixture(Response.json(first), Response.json([]))
    expect((await readPages(full.build, catalogOrder.prices)).data).toHaveLength(1000)
    expect(full.queries).toHaveLength(2)
    const short = fixture(Response.json(first.slice(0, 2)))
    expect((await readPages(short.build, catalogOrder.prices, 2)).data).toHaveLength(2)
    expect(short.queries[0].get("limit")).toBe("2")
    expect(short.queries).toHaveLength(1)
  })

  it("keeps microsecond timestamps and breaks ties in ascending ID order", async () => {
    const created_at = "2026-12-12T10:03:02.000003+00:00"
    const rows = first.map((p) => ({ created_at, booking_id: p.variant_id }))
    const { build, queries } = fixture(Response.json(rows), Response.json([]))
    await readPages(build, catalogOrder.reviews)
    expect(queries[1].get("order")).toBe("created_at.desc,booking_id.asc")
    expect(queries[1].get("or")).toBe(`(created_at.lt."${created_at}",and(created_at.eq."${created_at}",booking_id.gt."999"))`)
  })

  it("discards partial data on errors and stops a non-advancing cursor", async () => {
    for (const page of [Response.json(first), Response.json({ code: "42703", message: "column" }, { status: 400 })]) {
      const { build, queries } = fixture(Response.json(first), page)
      const result = await readPages(build, catalogOrder.prices)
      expect(result.data).toBeNull()
      expect(result.error).toBeTruthy()
      expect(queries).toHaveLength(2)
    }
  })
})
