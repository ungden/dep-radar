import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { runAiReview } from "@/lib/ai/review"

const { rpc, works } = vi.hoisted(() => ({ rpc: vi.fn(), works: vi.fn() }))
vi.mock("@/lib/supabase/env", () => ({ SUPABASE_URL: "https://storage.example.test" }))
vi.mock("@/lib/supabase/server", () => ({
  supabaseAdmin: () => ({
    rpc,
    from: () => {
      const query = { select: () => query, is: () => query, or: () => query, eq: () => query, order: () => query, limit: works }
      return query
    },
  }),
}))

const folder = "https://storage.example.test/storage/v1/object/public/works/owner/"
const work = { id: "post", pro_id: "owner", title: "Sơn gel", template_id: "nail-gel", image_paths: [folder + "photo.jpg"] }
const fetchImage = vi.fn()

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "")
  vi.stubEnv("GEMINI_API_KEY", "")
  vi.stubGlobal("fetch", fetchImage)
  works.mockResolvedValue({ data: [work] })
  rpc.mockImplementation((name) => ({ data: name === "banned_content" ? false : [] }))
  fetchImage.mockResolvedValue(new Response("image bytes", { headers: { "content-type": "image/jpeg" } }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("work review without an AI key", () => {
  it("checks an owner photo and keeps a valid work under the rules", async () => {
    expect(await runAiReview()).toMatchObject({ works: { kept: 1 } })
    expect(fetchImage).toHaveBeenCalledWith(work.image_paths[0], expect.objectContaining({ redirect: "error", cache: "no-store" }))
    expect(rpc).toHaveBeenCalledWith("apply_ai_work_decision", expect.objectContaining({ p_decision: "kept", p_model: "rules" }))
  })

  it("does not fetch a photo that normalizes outside the owner's storage folder", async () => {
    works.mockResolvedValue({ data: [{ ...work, image_paths: [folder + "../another/photo.jpg"] }] })
    expect(await runAiReview()).toMatchObject({ works: { hidden: 1 } })
    expect(fetchImage).not.toHaveBeenCalled()
  })

  it("retries an unavailable storage read instead of keeping an unchecked post", async () => {
    fetchImage.mockResolvedValue(new Response(null, { status: 503 }))
    expect(await runAiReview()).toMatchObject({ works: { skipped: 1 } })
    expect(rpc).not.toHaveBeenCalledWith("apply_ai_work_decision", expect.anything())
  })

  it("leaves the post queued if the database content filter fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    rpc.mockImplementation((name) => name === "banned_content" ? { data: null, error: { code: "unavailable" } } : { data: [] })
    expect(await runAiReview()).toMatchObject({ works: { failed: 1 } })
    expect(rpc).not.toHaveBeenCalledWith("apply_ai_work_decision", expect.anything())
  })
})
