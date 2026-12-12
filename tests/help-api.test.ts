import { describe, expect, it, vi } from "vitest"
import { POST } from "@/app/api/help/ask/route"
import { readAuthRequest } from "@/lib/auth/http"
import { MAX_BODY_BYTES } from "@/lib/auth/password-rules"
import { readLimitedBody } from "@/lib/server/read-limited-body"

const { generateJson, insert } = vi.hoisted(() => ({
  generateJson: vi.fn(),
  insert: vi.fn(() => ({ select: () => ({ single: () => ({ data: { id: "log-id" } }) }) })),
}))
vi.mock("@/lib/supabase/env", () => ({ backendEnabled: true }))
vi.mock("@/lib/ai/llm", () => ({ aiConfigured: () => true, modelName: () => "mock", generateJson }))
vi.mock("@/lib/supabase/server", () => ({
  authUser: async () => ({ id: "user-id" }),
  supabaseAdmin: () => ({ from: () => ({ insert }) }),
}))

const ask = (question: string) => POST(new Request("https://example.test/api/help/ask", {
  method: "POST",
  body: JSON.stringify({ question, audience: "khach" }),
}))

describe("help API", () => {
  it("masks contact info before the AI call and before writing the staff log", async () => {
    generateJson.mockResolvedValue({ answer: "Liên hệ 0901123456.", sources: ["lien-he-ho-tro"], covered: true })
    const response = await ask("Em muốn huỷ lịch, 0901123456, an@example.test")
    const reply = await response.json()
    expect(reply).toMatchObject({ id: "log-id", covered: false, handoff: true })
    expect(reply.answer).not.toContain("0901123456")
    const prompt = generateJson.mock.calls[0][0].parts[0].text
    expect(prompt).not.toMatch(/0901123456|an@example\.test/)
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      question: "Em muốn huỷ lịch, [số điện thoại], [email]",
      answer: reply.answer,
      account_id: "user-id",
    }))
  })

  it("rejects oversized unannounced UTF-8 bodies before contacting the AI", async () => {
    generateJson.mockClear()
    expect((await ask("ệ".repeat(Math.ceil(MAX_BODY_BYTES / 3)))).status).toBe(413)
    expect(generateJson).not.toHaveBeenCalled()
  })
})

describe("bounded request and image streams", () => {
  it("rejects malformed UTF-8 instead of changing the submitted password", async () => {
    const request = new Request("https://example.test/api/auth/signup", {
      method: "POST", body: new Blob(['{"password":"', new Uint8Array([0xff]), '"}']),
    })
    expect(await readAuthRequest(request, { take: () => true })).toMatchObject({ ok: false, status: 400 })
  })

  it("cancels on the first chunk beyond the real byte limit, even with stale headers", async () => {
    const cancel = vi.fn()
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(3))
        controller.enqueue(new Uint8Array(2))
      },
      cancel,
    })
    const response = new Response(body, { headers: { "content-length": "1" } })
    expect(await readLimitedBody(response, 4)).toBeNull()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it("allows exactly the byte limit and preserves the UTF-8 text", async () => {
    expect((await readLimitedBody(new Response("ệ"), 3))?.toString()).toBe("ệ")
  })
})
