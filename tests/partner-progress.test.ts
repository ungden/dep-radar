import { describe, expect, it } from "vitest"
import { appointmentAt } from "@/lib/appointments"
import { hasContactInfo } from "@/lib/ai/rules"
import { getTemplate } from "@/lib/catalog"
import { helpMessage, shareOf, stuckReason } from "@/lib/growth"
import { serviceJsonLd } from "@/lib/json-ld"
import { partnerProgress, partnerProgressText, suggestedBio, suggestedTitle, type PartnerSetup, type PartnerStepKey } from "@/lib/partner"
import { priceBand } from "@/lib/trade"
import type { CategoryId } from "@/lib/types"

const setup: PartnerSetup = {
  profile: { id: "p", slug: "p", display_name: "Đối tác", title: "Thợ nail", bio: "", categories: ["nail"], city: "Hà Nội", district: "Ba Đình", home_service: false, studio_address: null, max_travel_km: 10, equipment: null, avatar_path: null, hours_confirmed: false, terms_accepted_at: null, published: false, accepting_jobs: false, review_status: "draft", review_note: null, identity_status: "none" },
  services: [{ template_id: "nail-gel", active: false, prices: { hand: 250000 } }],
  hours: [{ weekday: 1, startMin: 540, endMin: 1140 }], workCount: 0,
}
const done = (value: PartnerSetup) => Object.fromEntries(partnerProgress(value).map((s) => [s.key, s.done]))
const almost: PartnerSetup = { ...setup, services: [{ ...setup.services[0], active: true }], profile: { ...setup.profile!, home_service: true, hours_confirmed: true, avatar_path: "p/a.jpg" } }

describe("saved partner progress", () => {
  it("asks only for the job, a price, the hours and a face", () => {
    expect(partnerProgress(almost).map((s) => s.key)).toEqual(["work", "services", "hours", "photo", "submit"])
    expect(done(almost)).toEqual({ work: true, services: true, hours: true, photo: true, submit: false })
    expect(partnerProgressText(partnerProgress(almost))).toBe("Chỉ còn bấm gửi duyệt là xong")
  })
  it("requires active prices, confirmed hours and a profile photo", () => {
    expect(done({ ...setup, profile: { ...setup.profile!, home_service: true } })).toEqual({ work: true, services: false, hours: false, photo: false, submit: false })
    expect(done({ ...almost, hours: [] }).hours).toBe(false)
    expect(done({ ...almost, workCount: 5, profile: { ...almost.profile!, avatar_path: null } }).photo).toBe(false)
  })
  it("shows the place only to a spa, or when it is missing", () => {
    expect(done(setup).place).toBe(false)
    const spa = { ...almost, profile: { ...almost.profile!, kind: "spa" as const, home_service: false, studio_address: "12 Lê Lợi" } }
    expect(done(spa).place).toBe(true)
  })
  it("treats a profile that was sent as sent, and starts empty", () => {
    expect(partnerProgress({ ...setup, profile: null, services: [], hours: [] }).every((s) => !s.done)).toBe(true)
    const sent = partnerProgress({ ...almost, profile: { ...almost.profile!, review_status: "pending" } })
    expect(sent.every((s) => s.done)).toBe(true)
    expect(partnerProgressText(sent)).toBe("")
  })
})

describe("words written for the partner", () => {
  const all: CategoryId[] = ["nail", "makeup", "skincare", "hair", "lash-brow", "massage", "photophone", "camera", "short-video", "product-photo"]
  it("fit the database's limits and pass our own profile rules", () => {
    for (const categories of [["nail"], ["makeup", "hair"], all] as CategoryId[][]) {
      const title = suggestedTitle(categories)
      expect(title.length).toBeGreaterThanOrEqual(3)
      expect(title.length).toBeLessThanOrEqual(80)
      expect(hasContactInfo(`${title}\n${suggestedBio({ categories, district: "Ba Đình", city: "Hà Nội" })}`)).toBe(false)
    }
    expect(suggestedTitle(["makeup", "hair"])).toBe("Makeup và tóc tận nơi")
    expect(suggestedTitle([])).toBe("")
  })
})

describe("the staff's message", () => {
  const p = { name: "Lan", missing: ["hours", "photo"] as PartnerStepKey[], published: false, review_status: "draft" }
  it("says what is missing, and never asks for more than that", () => {
    expect(stuckReason(p)).toBe("Còn thiếu giờ làm, ảnh đại diện")
    expect(helpMessage(p)).toContain("còn thiếu giờ làm, ảnh đại diện là gửi duyệt được")
    expect(helpMessage({ ...p, missing: [] })).toContain("chỉ còn bấm gửi duyệt")
    expect(stuckReason({ ...p, missing: [], review_status: "changes_requested" })).toBe("Được yêu cầu sửa, chưa gửi lại")
  })
})

it("shows a share only where it means something", () => {
  expect(shareOf(2, 17)).toBe("12%")
  expect(shareOf(0, 0)).toBe("")
  expect(shareOf(12, 2)).toBe("")
})

describe("a service page for search engines", () => {
  it("states the listed price range and nothing it cannot back", () => {
    const template = getTemplate("nail-gel")!
    const service = serviceJsonLd(template)["@graph"][0] as Record<string, any>
    expect([service.offers.lowPrice, service.offers.highPrice]).toEqual(priceBand(template))
    expect(service.offers.priceCurrency).toBe("VND")
    expect(service).not.toHaveProperty("aggregateRating")
  })
})

describe("appointment date input", () => {
  it("rejects a date rollover and an impossible time", () => {
    expect(appointmentAt("2026-02-30", "09:00")).toBeNull()
    expect(appointmentAt("2026-10-19", "25:00")).toBeNull()
    expect(appointmentAt("2026-10-19", "09:60")).toBeNull()
  })
  it("keeps valid local time and leap days", () => {
    expect(appointmentAt("2028-02-29", "09:30")).toBe("2028-02-29T02:30:00.000Z")
  })
})
