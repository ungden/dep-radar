import { describe, expect, it } from "vitest"
import { inboxPreview } from "@/lib/chat-inbox"
import { LOCATION_BODY_PREFIX, LOCATION_PREVIEW } from "@/lib/chat-location"

describe("chat inbox previews", () => {
  it("hides empty threads and describes text, photos and locations", () => {
    expect(inboxPreview([])).toBe("")
    expect(inboxPreview([{ body: "Đã đến", image_paths: [] }])).toBe("Đã đến")
    expect(inboxPreview([{ body: "", image_paths: ["photo.jpg"] }])).toBe("Đã gửi ảnh")
    expect(inboxPreview([{ body: LOCATION_BODY_PREFIX + "10.1,106.7", image_paths: [] }])).toBe(LOCATION_PREVIEW)
  })
})
