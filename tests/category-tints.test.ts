import { expect, it } from "vitest"
import { CATEGORY_TINTS } from "@/lib/design/category-icons"

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

it("keeps category labels readable on their own tint", () => {
  for (const [id, { bg, fg }] of Object.entries(CATEGORY_TINTS))
    expect((luminance(bg) + 0.05) / (luminance(fg) + 0.05), id).toBeGreaterThanOrEqual(4.5)
})
