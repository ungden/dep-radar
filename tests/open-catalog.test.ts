import { describe, expect, it } from "vitest"
import { CATEGORIES, OPEN_CATEGORIES, OPEN_VERTICALS, openCategory, verticalOf } from "@/lib/catalog"
import { MODEL_SERVICES_OPEN } from "@/lib/launch"
import { OCCASIONS, occasionTemplates } from "@/lib/occasions"

describe("what the storefront offers", () => {
  it("leaves out the model trade while it is closed, and nothing else", () => {
    const hidden = CATEGORIES.filter((c) => !openCategory(c.id))
    expect(hidden.every((c) => verticalOf(c.id) === "model")).toBe(true)
    expect(hidden.length > 0).toBe(!MODEL_SERVICES_OPEN)
    expect(OPEN_CATEGORIES.length + hidden.length).toBe(CATEGORIES.length)
    expect(OPEN_VERTICALS.some((v) => v.id === "model")).toBe(MODEL_SERVICES_OPEN)
  })

  it("never suggests a closed service inside an occasion", () => {
    for (const o of OCCASIONS) {
      const offered = occasionTemplates(o)
      expect(offered.length, o.id).toBeGreaterThan(0)
      for (const t of offered) expect(openCategory(t.category), `${o.id}: ${t.id}`).toBe(true)
    }
  })
})
