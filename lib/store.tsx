"use client"

import { watchStudioBookingSetting } from "./booking-features"
import { backendEnabled } from "./supabase/env"
import { listingLocationOpen, providerLocationOpen } from "./launch"

import * as React from "react"
import { useRouter } from "next/navigation"
import { getTemplate } from "./catalog"
import { buildQuote, isUrgent } from "./pricing"
import type { AppSnapshot } from "./api/snapshot"
import { distanceFromPointKm, travelDistanceKm, type LatLng } from "./geo"
import { fromPriceIn, mainCategory, proLevelIn, type Level } from "./levels"
import type { CategoryId, CustomerAddress, PriceQuote, Pro, ProService, Review, Work } from "./types"

/**
 * The client-side view of server state.
 *
 * Everything here arrives from the database with the page (lib/api/snapshot.ts),
 * including which city the customer is browsing -- that lives in a cookie, so the
 * feed is already filtered when the page reaches the browser. Writes go to a
 * server action and then ask Next.js to re-render the route, so the screen shows
 * what the database decided rather than what the browser hoped.
 */
export type AppState = AppSnapshot

const StoreContext = React.createContext<AppState | null>(null)
const RefreshContext = React.createContext<() => void>(() => {})

export function StoreProvider({ snapshot, children }: { snapshot: AppSnapshot; children: React.ReactNode }) {
  const router = useRouter()
  const refresh = React.useCallback(() => router.refresh(), [router])
  const [studioSetting, setStudioSetting] = React.useState<{ source: AppSnapshot["platform"]; value: boolean } | null>(null)
  const studioBookingOpen = studioSetting?.source === snapshot.platform ? studioSetting.value : snapshot.platform.studioBookingOpen
  React.useEffect(() => backendEnabled ? watchStudioBookingSetting({
    readOnStart: false,
    read: async () => {
      const { supabaseBrowser } = await import("./supabase/client")
      const { data, error } = await supabaseBrowser().from("platform_settings").select("studio_booking_open").eq("id", true).single()
      return !error && data && typeof data.studio_booking_open === "boolean" ? data.studio_booking_open : null
    },
    onChange: (open) => setStudioSetting((prev) =>
      prev?.source === snapshot.platform && prev.value === open ? prev : { source: snapshot.platform, value: open }),
    isActive: () => document.visibilityState !== "hidden",
    subscribeFocus: (sync) => {
      window.addEventListener("focus", sync)
      document.addEventListener("visibilitychange", sync)
      return () => { window.removeEventListener("focus", sync); document.removeEventListener("visibilitychange", sync) }
    },
  }) : undefined, [snapshot.platform])
  const value = React.useMemo(() => ({ ...snapshot, platform: { ...snapshot.platform, studioBookingOpen } }), [snapshot, studioBookingOpen])

  return (
    <StoreContext.Provider value={value}>
      <RefreshContext.Provider value={refresh}>{children}</RefreshContext.Provider>
    </StoreContext.Provider>
  )
}

export function useApp(): AppState {
  const value = React.useContext(StoreContext)
  if (!value) throw new Error("useApp must be used inside StoreProvider")
  return value
}

/** Re-read the page's server data, after a write. */
export function useRefresh() {
  return React.useContext(RefreshContext)
}

// ---------------------------------------------------------------------------
// Selectors. Pure, and all of them read the snapshot rather than a constant.

// Snapshots are immutable. Key indexes by the actual array so they cannot
// outlive a discarded snapshot or be reused for another account's data.
const proIndex = new WeakMap<Pro[], Map<string, Pro>>()
export function getPro(s: AppState, idOrSlug: string): Pro | undefined {
  let index = proIndex.get(s.pros)
  if (!index) {
    index = new Map()
    for (const pro of s.pros) {
      index.set(pro.id, pro)
      index.set(pro.uuid, pro)
    }
    proIndex.set(s.pros, index)
  }
  return index.get(idOrSlug)
}

function groupByPro<T extends { proId: string }>() {
  const cache = new WeakMap<T[], Map<string, T[]>>()
  return (rows: T[], id: string) => {
    let index = cache.get(rows)
    if (!index) {
      index = new Map()
      for (const row of rows) {
        const group = index.get(row.proId)
        if (group) group.push(row)
        else index.set(row.proId, [row])
      }
      cache.set(rows, index)
    }
    return index.get(id) ?? []
  }
}
const listingsByPro = groupByPro<ProService>()
const workByPro = groupByPro<Work>()

/** Kept for call sites that used to read a module constant. */
export const proView = getPro

export function servicesOf(s: AppState, proId: string, includeInactive = false): ProService[] {
  const pro = getPro(s, proId)
  if (!pro) return []
  const mine = s.session?.proId === pro.id
  const list = mine ? s.myServices : listingsByPro(s.proServices, pro.id)
  return list.filter((x) => includeInactive || (x.active && providerLocationOpen(pro, s.platform?.studioBookingOpen) && listingLocationOpen(getTemplate(x.templateId), pro, s.platform?.studioBookingOpen)))
}

/** What can be booked on its own: everything listed but the add-ons (nail art per finger…). */
export function bookableServicesOf(s: AppState, proId: string): ProService[] {
  return servicesOf(s, proId).filter((x) => !getTemplate(x.templateId)?.addon)
}

export function priceOf(s: AppState, proId: string, templateId: string, variantId: string): number | null {
  const svc = servicesOf(s, proId).find((x) => x.templateId === templateId)
  return svc?.prices[variantId] ?? null
}

export function fromPrice(s: AppState, proId: string, templateId?: string): number | null {
  // Add-ons (per finger…) are never the "from" price of a person.
  const list = servicesOf(s, proId).filter((x) => (templateId ? x.templateId === templateId : !getTemplate(x.templateId)?.addon))
  const prices = list.flatMap((x) => Object.values(x.prices))
  return prices.length ? Math.min(...prices) : null
}

/** The lowest price a person lists in one category. */
export function categoryFromPrice(s: AppState, proId: string, category: CategoryId): number | null {
  const pro = getPro(s, proId)
  return pro ? fromPriceIn(servicesOf(s, pro.id), pro.id, category, s.platform?.studioBookingOpen) : null
}

/** The price level a person picked most often in a category (lib/levels.ts). */
export function categoryLevel(s: AppState, proId: string, category: CategoryId): Level | null {
  const pro = getPro(s, proId)
  return pro ? proLevelIn(servicesOf(s, pro.id), pro.id, category, s.platform?.studioBookingOpen) : null
}

/** The category a person lists the most packages in. */
export function mainCategoryOf(s: AppState, proId: string): CategoryId | null {
  const pro = getPro(s, proId)
  return pro ? mainCategory(servicesOf(s, pro.id), pro, s.platform?.studioBookingOpen) : null
}

export const reviewsOf = (s: AppState, proId: string): Review[] => s.reviews.filter((r) => r.proId === proId)

export const worksOf = (s: AppState, proId: string) => workByPro(s.works, proId).slice()

export function distanceToCustomer(
  s: AppState,
  proId: string,
  address: CustomerAddress | null = s.customerAddress,
) {
  const pro = getPro(s, proId)
  if (!pro || !address) return null
  return travelDistanceKm(pro.city, pro.district, address.city, address.district)
}

/**
 * How far a person is from the customer: from the browser location when the
 * customer shared it in this tab, otherwise from their saved address.
 */
export function distanceFrom(s: AppState, proId: string, here: LatLng | null) {
  if (!here) return distanceToCustomer(s, proId)
  const pro = getPro(s, proId)
  return pro ? distanceFromPointKm(here, pro.city, pro.district) : null
}

export type HomeAvailability = { ok: true } | { ok: false; reason: string }

/**
 * A preview of what the database will say. `availability_problem()` is the real
 * answer, checked again on every write; this only keeps the form from asking for
 * something that cannot work.
 */
export function homeAvailability(
  s: AppState,
  proId: string,
  templateId: string,
  address: CustomerAddress,
): HomeAvailability {
  const pro = getPro(s, proId)
  if (!pro) return { ok: false, reason: "Không tìm thấy người làm." }
  const template = getTemplate(templateId)
  if (!pro.homeService) return { ok: false, reason: `${pro.name} chỉ nhận làm tại studio.` }
  if (template?.studioOnly) return { ok: false, reason: "Dịch vụ này cần thiết bị tại studio." }
  const km = travelDistanceKm(pro.city, pro.district, address.city, address.district)
  if (km === null) return { ok: false, reason: `${pro.name} chỉ nhận khách tại ${pro.city}.` }
  if (km > pro.maxTravelKm) {
    return {
      ok: false,
      reason: `Khoảng ${km.toLocaleString("vi-VN")} km, vượt phạm vi di chuyển tối đa ${pro.maxTravelKm} km của ${pro.name}.`,
    }
  }
  return { ok: true }
}

/** The same arithmetic the server does, for showing a total before submitting. */
export function quoteFor(
  s: AppState,
  input: { proId: string; price: number; atHome: boolean; address: CustomerAddress | null; date: string; time: string },
): PriceQuote {
  const pro = getPro(s, input.proId)
  const distanceKm =
    input.atHome && pro && input.address
      ? travelDistanceKm(pro.city, pro.district, input.address.city, input.address.district)
      : null
  return buildQuote({
    servicePrice: input.price,
    atHome: input.atHome,
    distanceKm,
    urgent: isUrgent(input.date, input.time),
  })
}

export const formatAddress = (a: CustomerAddress) => [a.detail, a.district, a.city].filter(Boolean).join(", ")
