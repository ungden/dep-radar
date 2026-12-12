import type { SetAllCookies } from "@supabase/ssr"
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { config, middleware } from "@/middleware"

const db = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), account: vi.fn() }))
vi.mock("@/lib/supabase/env", () => ({ SUPABASE_ANON_KEY: "anon", SUPABASE_URL: "https://example.test", backendEnabled: true }))
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, { cookies }: { cookies: { setAll: SetAllCookies } }) => ({
    auth: {
      getUser: () => db.getUser(cookies.setAll),
      getSession: () => db.getSession(cookies.setAll),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: db.account }) }) }),
  }),
}))

const visit = (path: string) => middleware(new NextRequest(`https://example.test${path}`))
const refresh = (write: SetAllCookies) => {
  write([{ name: "session", value: "refreshed", options: { path: "/", secure: true } }], { "Cache-Control": "private, no-store" })
  write([{ name: "stale", value: "", options: { path: "/", maxAge: 0 } }], {})
}

beforeEach(() => {
  vi.resetAllMocks()
  db.getUser.mockResolvedValue({ data: { user: null } })
})

describe("middleware", () => {
  it("skips brand files and self-authenticating handlers, keeps page guards", () => {
    const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url })
    expect(matches("/api/help/ask")).toBe(false)
    expect(matches("/api/payments/qr")).toBe(false)
    expect(matches("/brand/icon-192.png")).toBe(false)
    expect(matches("/admin")).toBe(true)
    expect(matches("/studio/profile")).toBe(true)
  })

  it("refreshes public pages without a remote user lookup and forwards the new cookie", async () => {
    db.getSession.mockImplementation(refresh)
    const response = await visit("/me")
    expect(db.getUser).not.toHaveBeenCalled()
    expect(response.headers.get("x-middleware-request-x-pathname")).toBe("/me")
    expect(response.headers.get("x-middleware-request-cookie")).toContain("session=refreshed")
    expect(response.cookies.get("session")?.secure).toBe(true)
    expect(response.headers.get("Cache-Control")).toContain("no-store")
  })

  it("verifies identity on protected pages, retaining the original query after login", async () => {
    const response = await visit("/me/email?from=profile")
    expect(db.getUser).toHaveBeenCalledOnce()
    expect(db.getSession).not.toHaveBeenCalled()
    const login = new URL(response.headers.get("Location")!)
    expect(login.pathname).toBe("/login")
    expect(login.searchParams.get("next")).toBe("/me/email?from=profile")
    expect((await visit("/book/provider")).status).toBe(200)
    expect((await visit("/admin/cskh")).status).toBe(307)
  })

  it("preserves refreshed and removed cookies on the phone and admin redirects", async () => {
    db.getUser.mockImplementation((write: SetAllCookies) => {
      refresh(write)
      return { data: { user: { id: "user" } } }
    })
    db.account.mockResolvedValue({ data: { phone: null, is_admin: false } })
    for (const [path, target] of [["/studio", "/me/so-dien-thoai"], ["/admin", "/"]]) {
      const response = await visit(path)
      expect(new URL(response.headers.get("Location")!).pathname).toBe(target)
      expect(response.cookies.get("session")?.value).toBe("refreshed")
      expect(response.cookies.get("stale")?.maxAge).toBe(0)
      expect(response.headers.get("Cache-Control")).toContain("no-store")
    }
  })
})
