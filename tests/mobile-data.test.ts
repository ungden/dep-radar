import { createRequire } from "node:module"
import { afterEach, describe, expect, it, vi } from "vitest"
import { redirectSystemPath } from "../apps/mobile/src/app/+native-intent"
import { forSharedCache } from "../apps/mobile/src/data/shared-cache"
import { withArrivals } from "../apps/mobile/src/state/chat-history"
import { chatRefresh } from "../lib/chat-refresh"

describe("mobile native links", () => {
  it.each([true, false])("preserves valid routes and OAuth parameters verbatim (initial=%s)", (initial) => {
    for (const path of [
      "/",
      "dep360://auth/callback?code=abc%2Bdef%2Fghi%3D&state=one+two",
      "dep360://auth/callback#error_description=Access%20denied",
      "https://360dep.vn/pros/nguy%E1%BB%85n?city=H%C3%A0%20N%E1%BB%99i&offer=50%25",
      "/tim?q=phun%20môi&next=%2Ftim%3Fq%3DH%25C3%25A0",
    ]) expect(redirectSystemPath({ path, initial })).toBe(path)
  })

  it.each([true, false])("ignores malformed percent escapes and UTF-8 (initial=%s)", (initial) => {
    for (const path of ["/pros/%", "dep360://tim?q=%ZZ", "https://360dep.vn/tim?q=%E1%BB", "/tim#%FF"]) {
      expect(redirectSystemPath({ path, initial })).toBeNull()
    }
  })
})

describe("mobile production configuration", () => {
  const configure = createRequire(import.meta.url)("../apps/mobile/app.config.js")
  const project = "ohjrocksurzkypcbfkha"
  const token = (ref: string, role: string) => `test.${Buffer.from(JSON.stringify({ ref, role })).toString("base64url")}.test`
  const config = { slug: "360dep" }
  function build(url: string, key: string) {
    vi.stubEnv("EAS_BUILD_PROFILE", "production")
    vi.stubEnv("EXPO_PUBLIC_SUPABASE_URL", url)
    vi.stubEnv("EXPO_PUBLIC_SUPABASE_ANON_KEY", key)
    return configure({ config })
  }
  afterEach(() => { vi.unstubAllEnvs() })
  it("accepts both project URLs with a public key", () => {
    expect(build("https://360dep.supabase.co/", token(project, "anon"))).toBe(config)
    expect(build(`https://${project}.supabase.co`, "sb_publishable_example")).toBe(config)
  })
  it("rejects unknown origins, private keys and another project's anon JWT", () => {
    const url = "https://360dep.supabase.co"
    expect(() => build("https://other.supabase.co", token(project, "anon"))).toThrow()
    expect(() => build(url, token(project, "service_role"))).toThrow()
    expect(() => build(url, token("other", "anon"))).toThrow()
    expect(() => build(url, "sb_secret_example")).toThrow()
  })
})

describe("mobile shared city cache", () => {
  it("omits a private owner and every dependent row without mutating their signed-in view", () => {
    const signedIn = {
      pros: [{ id: "guest", uuid: "1" }, { id: "partner", uuid: "2" }],
      works: [{ id: "a", proUuid: "1" }, { id: "b", proUuid: "2" }, { id: "c", proUuid: "2" }],
      reviews: [{ proId: "partner" }, { proId: "guest" }],
      services: [{ proId: "partner", active: true }, { proId: "guest", active: true }],
      stats: { a: 2, b: 5, c: 1 },
    }
    const original = structuredClone(signedIn)
    expect(forSharedCache(signedIn, "2")).toEqual({
      pros: [{ id: "guest", uuid: "1" }],
      works: [{ id: "a", proUuid: "1" }],
      reviews: [{ proId: "guest" }],
      services: [{ proId: "guest", active: true }],
      stats: { a: 2 },
    })
    expect(signedIn).toEqual(original)
    expect(forSharedCache(signedIn, "absent")).toBe(signedIn)
  })
  it("keeps inactive prices and notes out of the cache even for a listed partner", () => {
    const active = { proId: "partner", active: true, notes: { bridal: "public" } }
    const inactive = { proId: "partner", active: false, notes: { bridal: "private" } }
    const data = { pros: [{ id: "partner", uuid: "2" }], works: [], reviews: [], services: [active, inactive], stats: {} }
    expect(forSharedCache(data, null)).toEqual({ ...data, services: [active] })
    expect(data.services).toEqual([active, inactive])
  })
})

describe("mobile chat history", () => {
  it("keeps realtime messages during a history read, deduplicated and in send order", () => {
    const first = { id: "1", createdAt: "2026-12-12T08:00:01Z" }
    const photo = { id: "2", createdAt: "2026-12-12T08:00:03Z" }
    const latest = { id: "3", createdAt: "2026-12-12T15:00:04+07:00" }
    const history = [first, latest]
    expect(withArrivals(history, [latest, photo, photo])).toEqual([first, photo, latest])
    expect(withArrivals(history, [latest])).toBe(history)
    expect(history).toEqual([first, latest])
  })

  it("orders Realtime arrivals by microseconds and then message id, matching the SQL cursor", () => {
    const first = { id: "3", createdAt: "2026-12-12T08:00:00.123001Z" }
    const second = { id: "1", createdAt: "2026-12-12T15:00:00.123002+07:00" }
    const third = { id: "2", createdAt: "2026-12-12T08:00:00.123002Z" }
    expect(withArrivals([third], [second])).toEqual([second, third])
    expect(withArrivals([second, third], [first])).toEqual([first, second, third])
    expect(withArrivals([third], [second, first])).toEqual([first, second, third])
  })
})

describe("web conversation and mobile unread refresh", () => {
  afterEach(() => { vi.useRealTimers() })

  it("batches related events and permits one trailing read without concurrent requests", async () => {
    vi.useFakeTimers()
    let complete!: (value: number) => void
    const read = vi.fn<() => Promise<number>>()
      .mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
      .mockResolvedValue(0)
    const apply = vi.fn()
    const { schedule } = chatRefresh(read, apply)
    schedule()
    schedule()
    schedule()
    await vi.advanceTimersByTimeAsync(150)
    expect(read).toHaveBeenCalledOnce()
    schedule()
    schedule()
    await vi.advanceTimersByTimeAsync(500)
    expect(read).toHaveBeenCalledOnce()
    complete(2)
    await vi.advanceTimersByTimeAsync(500)
    expect(read).toHaveBeenCalledTimes(2)
    expect(apply.mock.calls).toEqual([[2], [0]])
  })

  it("discards queued and in-flight results on account change and recovers after errors", async () => {
    vi.useFakeTimers()
    let complete!: (value: number) => void
    const read = vi.fn<() => Promise<number>>()
      .mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(1)
    const apply = vi.fn()
    const onError = vi.fn()
    const { schedule, cancel } = chatRefresh(read, apply, onError)
    schedule()
    cancel()
    await vi.advanceTimersByTimeAsync(200)
    expect(read).not.toHaveBeenCalled()
    schedule()
    await vi.advanceTimersByTimeAsync(200)
    schedule()
    cancel()
    complete(99)
    await vi.advanceTimersByTimeAsync(200)
    expect(read).toHaveBeenCalledOnce()
    schedule()
    await vi.advanceTimersByTimeAsync(200)
    expect(apply).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledOnce()
    schedule()
    await vi.advanceTimersByTimeAsync(200)
    expect(apply.mock.calls).toEqual([[1]])
  })
})
