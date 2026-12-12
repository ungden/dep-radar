import { describe, expect, it } from "vitest"
import { assembleServices, attachSpaHours } from "@/lib/catalog-read"
import { PROS } from "@/lib/data"
import { getPro, servicesOf, worksOf, type AppState } from "@/lib/store"
import type { Pro } from "@/lib/types"

const listing = (pro_id: string, template_id: string, active = true) => ({ pro_id, template_id, active })
const artist = (uuid: string): Pro => ({ ...PROS[0], uuid, id: `artist-${uuid}`, published: true, acceptingJobs: true })

describe("shared catalogue assembly", () => {
  it("keeps prices and optional notes on the exact provider and template in listing order", () => {
    const rows = [listing("a", "nail-gel"), listing("b", "nail-gel"), listing("a", "nail-extension", false), listing("c", "nail-gel")]
    const prices = [
      { ...rows[1], variant_id: "hand", price: 180000 },
      { ...rows[2], variant_id: "tips", price: 140000, note: "Đã gồm gel" },
      { ...rows[0], variant_id: "hand", price: 90000, note: "" },
      { ...rows[0], variant_id: "hand-foot", price: 170000, note: "Tay và chân" },
    ]
    const result = assembleServices(rows, prices, new Map([["a", "linh"], ["b", "vy"]]))
    expect(result.map((x) => x.id)).toEqual(["linh:nail-gel", "vy:nail-gel", "linh:nail-extension", "c:nail-gel"])
    expect(result[0]).toMatchObject({ prices: { hand: 90000, "hand-foot": 170000 }, notes: { "hand-foot": "Tay và chân" } })
    expect(result[1]).toMatchObject({ prices: { hand: 180000 }, notes: {} })
    expect(result[2]).toMatchObject({ active: false, prices: { tips: 140000 }, notes: { tips: "Đã gồm gel" } })
    expect(result[3]).toMatchObject({ prices: {}, notes: {} })
  })

  it("keeps multiple opening intervals and ignores rows for other artists", () => {
    const profiles: Pro[] = [{ ...artist("a"), kind: "spa" }, artist("b"), { ...artist("c"), kind: "spa" }]
    const morning = { pro_id: "a", weekday: "1", start_min: "480", end_min: "720" }
    attachSpaHours(profiles, [morning, { ...morning, pro_id: "b" }, { ...morning, start_min: 780, end_min: 1020 }])
    expect(profiles[0].openingHours).toEqual([{ weekday: 1, startMin: 480, endMin: 720 }, { weekday: 1, startMin: 780, endMin: 1020 }])
    expect(profiles[1].openingHours).toBeUndefined()
    expect(profiles[2].openingHours).toEqual([])
  })

  it("isolates selectors by snapshot and honors the owner's inactive listings", () => {
    const pro = artist("a")
    const rows = [listing(pro.uuid, "nail-gel"), listing(pro.uuid, "nail-extension", false)]
    const proServices = assembleServices(rows, [], new Map([[pro.uuid, pro.id]]))
    const state = { pros: [pro], works: [{ id: "w", proId: pro.id }], proServices } as AppState
    expect(getPro(state, pro.uuid)).toBe(pro)
    expect(getPro(state, pro.id)).toBe(pro)
    expect(servicesOf(state, pro.id)).toEqual([proServices[0]])
    const own = { ...state, session: { proId: pro.id }, myServices: [proServices[1]] } as AppState
    expect(servicesOf(own, pro.id)).toEqual([])
    expect(servicesOf(own, pro.id, true)).toEqual([proServices[1]])
    worksOf(state, pro.id).pop()
    expect(worksOf(state, pro.id)).toHaveLength(1)
    const next = { ...state, pros: [], works: [], proServices: [] }
    expect(getPro(next, pro.id)).toBeUndefined()
    expect(worksOf(next, pro.id)).toEqual([])
    expect(servicesOf(next, pro.id)).toEqual([])
  })
})
