import { catalogOrder, readPages } from "@/lib/read-pages"
import { readStudioBookingOpen } from "./booking-features"
import { cache } from "react"
import { backendEnabled } from "@/lib/supabase/env"
import { supabaseServer } from "@/lib/supabase/server"
import { toProDetail, toProSummary, toReviewItem, toWorkItem } from "./map"
import { orLegacy } from "./errors"
import type { ListedService, ProDetail, ProSummary, ReviewItem, WorkItem } from "./types"

/**
 * Without a configured database there is nothing to read, and a build must not
 * fail over it: CI builds with no Supabase variables on purpose, to prove the app
 * degrades instead of crashing.
 */

/** Public profile fields. A phone number is not one of them. */
// Public identity lives on `pros`; `accounts` is private and holds the phone.
const PRO_PUBLIC = `
  id, slug, display_name, avatar_path, title, bio, highlights, categories,
  city, district, lat, lng, areas, home_service, studio_address, max_travel_km,
  years_exp, accepting_jobs, identity_status, rating_avg, rating_count,
  completed_jobs, response_minutes
`

const WORK_WITH_PRO = `
  id, slug, pro_id, template_id, title, description, image_paths, kind, sort_order,
  pros!works_pro_id_fkey!inner (slug, display_name, avatar_path, rating_avg, rating_count,
                                identity_status, published, suspended_at)
`

export async function listPros(filter: { city?: string; category?: string } = {}): Promise<ProSummary[]> {
  if (!backendEnabled) return []
  const supabase = await supabaseServer()
  const studioOpen = await readStudioBookingOpen()
  const { data, error } = await readPages(() => {
    let query = supabase.from("pros").select(PRO_PUBLIC).eq("published", true).is("suspended_at", null)
    if (!studioOpen) query = query.eq("home_service", true)
    if (filter.city) query = query.eq("city", filter.city)
    if (filter.category) query = query.contains("categories", [filter.category])
    return query
  }, catalogOrder.pros)
  if (error) throw error
  return (data ?? []).map((row) => toProSummary(row as never))
}

/**
 * Cached per request: generateMetadata and the page both ask for it. A suspended
 * profile is not a page, even for its owner or an admin, whose row level security
 * would otherwise let it through.
 */
export const getProBySlug = cache(async function getProBySlug(slug: string): Promise<ProDetail | null> {
  if (!backendEnabled) return null
  const supabase = await supabaseServer()
  // Links the database writes into notifications ("/pros/" || pro_id) carry the
  // row id, not the slug; the page redirects those to the slug.
  const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)
  const { data, error } = await supabase
    .from("pros")
    .select(PRO_PUBLIC)
    .eq(byId ? "id" : "slug", slug)
    .is("suspended_at", null)
    .maybeSingle()
  if (error) throw error
  return data ? toProDetail(data as never) : null
})

export async function listProServices(proId: string): Promise<ListedService[]> {
  if (!backendEnabled) return []
  const supabase = await supabaseServer()
  const [{ data: services, error: e1 }, { data: prices, error: e2 }] = await Promise.all([
    readPages(() => supabase.from("pro_services").select("template_id, active").eq("pro_id", proId), ["template_id"]),
    readPages(() => supabase.from("pro_service_prices").select("template_id, variant_id, price").eq("pro_id", proId), ["template_id", "variant_id"]),
  ])
  if (e1) throw e1
  if (e2) throw e2
  return (services ?? []).map((s) => ({
    templateId: s.template_id,
    active: s.active,
    prices: Object.fromEntries(
      (prices ?? []).filter((p) => p.template_id === s.template_id).map((p) => [p.variant_id, p.price]),
    ),
  }))
}

export async function listWorks(filter: { proId?: string; category?: string; limit?: number } = {}): Promise<WorkItem[]> {
  if (!backendEnabled) return []
  const supabase = await supabaseServer()
  const { data, error } = await readPages(() => {
    const query = supabase.from("works").select(WORK_WITH_PRO)
      .is("hidden_at", null)
      .eq("pros.published", true)
      .is("pros.suspended_at", null)
    return filter.proId ? query.eq("pro_id", filter.proId) : query
  }, catalogOrder.works, filter.limit)
  if (error) throw error
  const items = (data ?? []).map((row) => toWorkItem(row as never))
  return filter.category ? items.filter((w) => w.category === filter.category) : items
}

export async function listReviews(proId: string): Promise<ReviewItem[]> {
  if (!backendEnabled) return []
  const supabase = await supabaseServer()
  // A blind review is readable by its own author, but it is not public yet;
  // before the review rules migration there is no such thing.
  const { data, error } = await orLegacy((legacy) => readPages(() => {
    const query = supabase
      .from("reviews")
      // No join: `bookings` is private, so joining it would hide every review
      // from anyone who is not a party to it.
      .select("booking_id, pro_id, author_name, service_label, rating, tags, body, photo_paths, reply, created_at")
      .eq("pro_id", proId)
      .is("hidden_at", null)
    return legacy ? query : query.not("published_at", "is", null)
  }, catalogOrder.reviews))
  if (error) throw error
  return (data ?? []).map((row) => toReviewItem(row as never))
}

/** Bookable start times for one local date, generated from the freelancer's hours. */
export async function freeSlots(input: {
  proId: string
  templateId: string
  variantId: string
  quantity?: number
  date: string
  atHome: boolean
  lat?: number | null
  lng?: number | null
}): Promise<string[]> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("free_slots", {
    p_pro: input.proId,
    p_template: input.templateId,
    p_variant: input.variantId,
    p_quantity: input.quantity ?? 1,
    p_date: input.date,
    p_at_home: input.atHome,
    p_lat: input.lat ?? undefined,
    p_lng: input.lng ?? undefined,
  })
  if (error) throw error
  return (data ?? []) as unknown as string[]
}

/** Why a slot cannot be booked, in the customer's language, or null when it can. */
export async function availabilityProblem(input: {
  proId: string
  templateId: string
  variantId: string
  quantity?: number
  startsAt: string
  atHome: boolean
  lat?: number | null
  lng?: number | null
}): Promise<string | null> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("availability_problem", {
    p_pro: input.proId,
    p_template: input.templateId,
    p_variant: input.variantId,
    p_quantity: input.quantity ?? 1,
    p_starts_at: input.startsAt,
    p_at_home: input.atHome,
    p_lat: input.lat ?? undefined,
    p_lng: input.lng ?? undefined,
  })
  if (error) throw error
  return (data as string | null) ?? null
}

/** For a work's own page: enough for metadata, without loading the whole feed. */
export const getWorkBySlug = cache(async function getWorkBySlug(slug: string) {
  if (!backendEnabled) return null
  const supabase = await supabaseServer()
  const { data, error } = await supabase
    .from("works")
    .select(
      "id, slug, title, description, image_paths, kind, pros!works_pro_id_fkey!inner (slug, display_name, title, published, suspended_at)",
    )
    .eq("slug", slug)
    .is("hidden_at", null)
    .eq("pros.published", true)
    .is("pros.suspended_at", null)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const pro = Array.isArray(data.pros) ? data.pros[0] : data.pros
  return {
    slug: data.slug,
    title: data.title,
    description: data.description ?? "",
    images: data.image_paths ?? [],
    kind: data.kind === "before_after" ? ("before_after" as const) : ("work" as const),
    proSlug: pro?.slug ?? "",
    proName: pro?.display_name ?? "Chuyên viên",
    proTitle: pro?.title ?? "",
  }
})

/** Slugs for the sitemap, so it lists what is actually published. */
export async function listPublishedSlugs() {
  if (!backendEnabled) return { pros: [], works: [], offered: new Set<string>() }
  const supabase = await supabaseServer()
  const [pros, works] = await Promise.all([
    readPages(() => supabase.from("pros").select("slug, city, categories").eq("published", true).is("suspended_at", null), ["slug"]),
    readPages(() => supabase
      .from("works")
      .select("slug, pros!works_pro_id_fkey!inner (published, suspended_at)")
      .is("hidden_at", null)
      .eq("pros.published", true)
      .is("pros.suspended_at", null), ["slug"]),
  ])
  return {
    pros: (pros.data ?? []).map((p) => p.slug),
    /** "city|category" for every city and category someone offers: the landing pages worth indexing. */
    offered: new Set((pros.data ?? []).flatMap((p) => (p.categories ?? []).map((c: string) => `${p.city}|${c}`))),
    works: (works.data ?? []).map((w) => w.slug),
  }
}
