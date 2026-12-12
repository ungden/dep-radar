import { createClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"
import { messagePage, prependChat, readMessageHistory, refreshChat, signChatImages } from "@/lib/chat-history"

const timestamp = "2026-12-12T12:37:53.123456+07:00"
const page = Array.from({ length: 1000 }, (_, i) => ({ id: String(2000 - i), created_at: timestamp }))

function fixture(...responses: Response[]) {
  const queries: URLSearchParams[] = []
  const client = createClient("http://localhost", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url) => {
        queries.push(new URL(String(url)).searchParams)
        return responses.shift() ?? Response.json({ code: "unexpected" }, { status: 400 })
      },
    },
  })
  return {
    queries,
    load: () => readMessageHistory((columns) => client.from("messages").select(columns).eq("thread_id", "one")),
  }
}

describe("chat history", () => {
  it("keeps both ends of a long conversation and breaks timestamp ties at page boundaries", async () => {
    const older = { id: "1000", created_at: timestamp }
    const { load, queries } = fixture(Response.json(page), Response.json([older]))
    expect(await load()).toEqual([older, ...[...page].reverse()])
    expect(queries).toHaveLength(2)
    for (const q of queries) {
      expect(q.get("thread_id")).toBe("eq.one")
      expect(q.get("order")).toBe("created_at.desc,id.desc")
      expect(q.get("limit")).toBe("1000")
    }
    expect(queries[0].has("or")).toBe(false)
    expect(queries[1].get("or")).toBe(`(created_at.lt.${timestamp},and(created_at.eq.${timestamp},id.lt.1001))`)
  })

  it("reuses the legacy projection and stops after an exact page", async () => {
    const { load, queries } = fixture(Response.json({ code: "42703" }, { status: 400 }), Response.json(page), Response.json([]))
    expect(await load()).toHaveLength(1000)
    expect(queries.map((q) => q.get("select")?.includes("lat,lng"))).toEqual([true, false, false])
  })

  it("rejects partial history on a failed or non-advancing page", async () => {
    for (const next of [Response.json({ code: "42501" }, { status: 403 }), Response.json(page)]) {
      const { load, queries } = fixture(Response.json(page), next)
      await expect(load()).rejects.toThrow("Không tải được tin nhắn.")
      expect(queries).toHaveLength(2)
    }
  })

  it("signs unique private photos in batches and keeps working batches on failure", async () => {
    const paths = Array.from({ length: 205 }, (_, i) => `user/${i}.jpg`)
    const sign = vi.fn(async (batch: string[]) => {
      if (batch[0] === paths[100]) throw new Error("offline")
      return { data: batch.map((path) => ({ path, signedUrl: `signed/${path}` })) }
    })
    const urls = await signChatImages([...paths, paths[1], "https://example.com/image.jpg"], sign)
    expect(sign.mock.calls.map(([batch]) => batch.length)).toEqual([100, 100, 5])
    expect(urls.size).toBe(105)
    expect(urls.get(paths[0])).toBe("signed/user/0.jpg")
    expect(urls.has(paths[100])).toBe(false)
    expect(urls.get(paths[204])).toBe("signed/user/204.jpg")
  })
})

describe("conversation window", () => {
  const id = (n: number) => "00000000-0000-4000-b000-" + String(n).padStart(12, "0")
  const message = (n: number) => ({ id: id(n), createdAt: timestamp })
  it("keeps the lookahead out of signed photos and preserves the cursor when timestamps tie", async () => {
    const rows = Array.from({ length: 61 }, (_, i) => ({ id: id(61 - i), created_at: timestamp }))
    const params: URLSearchParams[] = []
    const client = createClient("http://localhost", "test", { global: { fetch: async (url) => {
      params.push(new URL(String(url)).searchParams)
      return Response.json(params.length === 1 ? rows : rows.slice(-1))
    } } })
    const read = (columns: string) => client.from("messages").select(columns).eq("thread_id", "one")
    const page = await messagePage(read)
    expect(page.hasOlder).toBe(true)
    expect(page.messages).toHaveLength(60)
    expect(page.messages[0].id).toBe(id(2))
    expect(params[0].get("limit")).toBe("61")
    expect(await messagePage(read, message(2))).toEqual({ messages: rows.slice(-1), hasOlder: false })
    expect(params[1].get("or")).toContain("id.lt." + id(2))
    await expect(messagePage(read, { ...message(1), id: "bad" })).rejects.toThrow()
    expect(params).toHaveLength(2)
  })
  it("retains overlapping windows, discards stale older pages and resets on lost access", () => {
    const page = { messages: [message(2), message(3)], hasOlder: true }
    const older = { messages: [message(1)], hasOlder: false }
    const joined = prependChat(page, message(2), older)
    expect(prependChat(joined, message(2), older)).toBe(joined)
    const latest = { messages: [message(3), message(4)], hasOlder: true }
    expect(refreshChat(joined, latest)).toEqual({ messages: [1, 2, 3, 4].map(message), hasOlder: false })
    const empty = { messages: [], hasOlder: false }
    expect(refreshChat(joined, empty)).toBe(empty)
  })
})
