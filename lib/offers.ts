import { isSpa, providerLocationOpen, serviceLocationOpen } from "./launch"
import { CATALOG, getTemplate, serviceDuration, serviceQuantity, verticalOf } from "./catalog"
import type { VerticalFilter } from "./feed"
import type { Category, CategoryId, Pro, ProService, ServiceTemplate, ServiceVariant, Work } from "./types"

/**
 * What the home page sells: catalogue services that somebody near the
 * customer actually offers, with the real lowest price and a real photo.
 * Pure, so the web and the native app list the same things.
 *
 * A service nobody offers in the city is not shown: a card that cannot be
 * booked is an advert for nothing.
 */
export interface ServiceOffer {
  template: ServiceTemplate
  /** Published freelancers in scope who list it and are taking bookings. */
  pros: Pro[]
  /** Lowest listed price among them, for the cheapest option. */
  fromPrice: number
  /** The offered option supplying the starting price, with its real minimum booking. */
  variant: ServiceVariant
  minimumQuantity: number
  minimumTotal: number
  durationMin: number
  /** A real photo of this service, if anyone has posted one. */
  photo?: string
}

export function listedOptions(template: ServiceTemplate, prices: Readonly<Record<string, number>>, studioBookingOpen = false) {
  if (!serviceLocationOpen(template, studioBookingOpen)) return []
  return template.variants.flatMap((variant) => {
    const unitPrice = prices[variant.id]
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return []
    const minimumQuantity = serviceQuantity(variant)
    return [{ variant, unitPrice, minimumQuantity, minimumTotal: unitPrice * minimumQuantity, durationMin: serviceDuration(variant, minimumQuantity) }]
  })
}

export function serviceOffers(input: {
  studioBookingOpen?: boolean
  pros: readonly Pro[]
  proServices: readonly ProService[]
  works: readonly Work[]
  city: string | null
  vertical: VerticalFilter
  proFilter?: (pro: Pro) => boolean
  priceFilter?: (minimumTotal: number) => boolean
}): ServiceOffer[] {
  const inScope = new Map(
    input.pros.filter((p) => providerLocationOpen(p, input.studioBookingOpen) && p.published && p.acceptingJobs && (!input.city || p.city === input.city) && (!input.proFilter || input.proFilter(p))).map((p) => [p.id, p]),
  )

  type Option = ReturnType<typeof listedOptions>[number]
  const byTemplate = new Map<string, { pros: Map<string, Pro>; start: Option; photo?: string }>()
  for (const listing of input.proServices) {
    const pro = inScope.get(listing.proId)
    if (!pro || !listing.active) continue
    const template = getTemplate(listing.templateId)
    if (!template || template.addon || (input.vertical !== "all" && verticalOf(template.category) !== input.vertical)) continue
    for (const option of listedOptions(template, listing.prices, input.studioBookingOpen || isSpa(pro))) {
      if (input.priceFilter && !input.priceFilter(option.minimumTotal)) continue
      const entry = byTemplate.get(template.id)
      if (!entry) {
        byTemplate.set(template.id, { pros: new Map([[pro.id, pro]]), start: option })
        continue
      }
      entry.pros.set(pro.id, pro)
      if (option.minimumTotal < entry.start.minimumTotal ||
          (option.minimumTotal === entry.start.minimumTotal && option.durationMin < entry.start.durationMin)) {
        entry.start = option
      }
    }
  }

  // Reserve first-choice photos before borrowing any from the same category.
  const photos = new Map<CategoryId, { proId: string; src: string }[]>()
  for (const work of input.works) {
    if (work.hiddenReason || !work.images[0] || !inScope.has(work.proId)) continue
    const src = work.kind === "before_after" ? work.images[1] || work.images[0] : work.images[0]
    const entry = byTemplate.get(work.templateId)
    if (entry && !entry.photo && entry.pros.has(work.proId)) entry.photo = src
    const list = photos.get(work.category) ?? []
    list.push({ proId: work.proId, src })
    photos.set(work.category, list)
  }

  // Stable sort keeps catalogue order when two services have the same supply.
  const offers = CATALOG.flatMap((template) => {
    const entry = byTemplate.get(template.id)
    if (!entry) return []
    const { start, photo } = entry
    return [{ template, pros: [...entry.pros.values()], fromPrice: start.unitPrice, variant: start.variant,
      minimumQuantity: start.minimumQuantity, minimumTotal: start.minimumTotal, durationMin: start.durationMin, photo }]
  }).sort((a, b) => b.pros.length - a.pros.length)

  const used = new Set(offers.map((o) => o.photo).filter(Boolean))
  for (const offer of offers) {
    if (offer.photo) continue
    const eligible = byTemplate.get(offer.template.id)!.pros
    const borrowed = photos.get(offer.template.category)?.find((p) => eligible.has(p.proId) && !used.has(p.src))
    if (borrowed) {
      offer.photo = borrowed.src
      used.add(borrowed.src)
    }
  }
  return offers
}

/**
 * The one row of category tiles on the home page. Twelve tiles in three rows
 * pushed the services off the first screen, so the row holds `size` tiles:
 * the categories with the most on offer here, then the ones coming soon, and
 * a last "Xem thêm" tile that opens the rest. A category chosen from the rest
 * takes the last place, so the choice stays in sight.
 */
export function categoryRow(
  categories: readonly Category[],
  offers: readonly ServiceOffer[],
  selected: CategoryId | "all",
  size = 5,
): { ordered: Category[]; row: Category[]; more: boolean; offered: Set<CategoryId> } {
  const count = new Map<CategoryId, number>()
  for (const o of offers) count.set(o.template.category, (count.get(o.template.category) ?? 0) + 1)
  const ordered = categories
    .map((c, order) => ({ c, order, n: count.get(c.id) ?? 0 }))
    .sort((a, b) => b.n - a.n || a.order - b.order)
    .map((x) => x.c)
  const offered = new Set(count.keys())
  if (ordered.length <= size) return { ordered, row: ordered, more: false, offered }
  const row = ordered.slice(0, size - 1)
  const chosen = ordered.find((c) => c.id === selected)
  if (chosen && !row.includes(chosen)) row[row.length - 1] = chosen
  return { ordered, row, more: true, offered }
}

/** Sort by the nearest provider actually eligible for this offer; unknown distances stay last. */
export function sortServiceOffers(
  offers: readonly ServiceOffer[],
  sort: "match" | "price" | "near",
  distanceTo: (proId: string) => number | null,
): ServiceOffer[] {
  if (sort === "price") return [...offers].sort((a, b) => a.minimumTotal - b.minimumTotal)
  if (sort !== "near") return [...offers]
  const ranked = offers.map((offer) => ({
    offer,
    distance: Math.min(...offer.pros.map((pro) => distanceTo(pro.id) ?? Number.POSITIVE_INFINITY)),
  }))
  return ranked.sort((a, b) => a.distance === b.distance ? 0 : a.distance - b.distance).map(({ offer }) => offer)
}
