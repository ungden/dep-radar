// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ eq: vi.fn(), upsert: vi.fn(), row: {} as Record<string, unknown> }))
vi.mock("@/lib/uploads", () => ({ uploadImage: vi.fn() }))
vi.mock("@/lib/supabase/client", () => ({
  supabaseBrowser: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "uuid-of-the-account" } } }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
    from: () => ({
      select: () => ({ eq: (...args: unknown[]) => { mocks.eq(...args); return { maybeSingle: async () => mocks.row } } }),
      upsert: async (value: unknown) => { mocks.upsert(value); return { error: null } },
    }),
  }),
}))

import { PayoutForm } from "@/components/payout"

let host: HTMLDivElement
let root: Root
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label))

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  mocks.eq.mockClear()
  mocks.upsert.mockClear()
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe("partner payout account", () => {
  it("reads and saves under the account id, never the public slug", async () => {
    mocks.row = { data: { bank_name: "MB Bank", account_number: "0123456789", account_holder: "LINH PHAM", qr_path: null }, error: null }
    await act(async () => root.render(<PayoutForm />))
    expect(mocks.eq).toHaveBeenCalledWith("pro_id", "uuid-of-the-account")
    await act(async () => button("Lưu thông tin nhận tiền")!.click())
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ pro_id: "uuid-of-the-account", account_number: "0123456789" }))
    expect(host.textContent).toContain("Đã lưu")
  })

  it("offers a retry, not an empty form, when the saved account cannot be read", async () => {
    mocks.row = { data: null, error: { message: "down" } }
    await act(async () => root.render(<PayoutForm />))
    expect(host.querySelector("input")).toBeNull()
    expect(button("Thử lại")).toBeTruthy()
  })
})
