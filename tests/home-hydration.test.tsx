// @vitest-environment jsdom
import { act } from "react"
import { hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { HomeView } from "@/app/home-view"
import { AppShell } from "@/components/layout/app-shell"
import { ServerClock } from "@/lib/clock"
import { PROS, PRO_SERVICES, WORKS } from "@/lib/data"
import { StoreProvider, type AppState } from "@/lib/store"

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/lib/supabase/env", () => ({ backendEnabled: false }))
vi.mock("@/lib/client-actions", () => ({ actions: {} }))

it("hydrates the home feed without replacing its HTML and switches to following", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const host = document.createElement("div")
  document.body.append(host)
  const initial = Date.parse("2026-12-12T16:59:59Z")
  const snapshot = {
    session: null, city: null, followedPros: [], unreadNotifications: 0,
    platform: { studioBookingOpen: false },
    pros: PROS.map((p) => ({ ...p, uuid: p.id, acceptingJobs: true, published: true })),
    proServices: PRO_SERVICES,
    works: WORKS.map((w) => ({ ...w, dbId: w.id, kind: "photo", createdAt: new Date(initial).toISOString() })),
  } as unknown as AppState
  const page = (data: AppState) => (
    <StoreProvider snapshot={data}>
      <ServerClock initial={initial}>
        <AppShell><HomeView /></AppShell>
      </ServerClock>
    </StoreProvider>
  )
  const onRecoverableError = vi.fn()
  let root: Root | undefined
  try {
    host.innerHTML = renderToString(page(snapshot))
    const follow = [...host.querySelectorAll("button")].find((button) => button.textContent === "Theo dõi")
    expect(follow).toBeDefined()
    await act(async () => { root = hydrateRoot(host, page(structuredClone(snapshot)), { onRecoverableError }) })
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(host.contains(follow!)).toBe(true)
    await act(async () => follow!.click())
    expect(host.textContent).toContain("Chưa có tác phẩm từ chuyên viên bạn theo dõi.")
  } finally {
    await act(async () => root?.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
