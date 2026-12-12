import type { Pro, ProService } from "./types"

/** Public status only: database error messages never cross into the page data. */
export function catalogReadStatus(results: {
  pros: { error: unknown }
  prices: { error: unknown }
  listings: { error: unknown }
  works: { error: unknown }
}) {
  return {
    catalogError: Boolean(results.pros.error || results.prices.error || results.listings.error),
    worksError: Boolean(results.works.error || results.pros.error),
  }
}

// Both clients read projections that vary by migration (e.g. no note on older databases).
type Row = Record<string, any>

/** Join on the database key, before substituting the public slug in client data. */
export function assembleServices(
  listings: readonly Row[],
  prices: readonly Row[],
  slugOf: ReadonlyMap<string, string>,
): ProService[] {
  const byListing = new Map<string, Row[]>()
  for (const price of prices) {
    const key = `${price.pro_id}:${price.template_id}`
    const group = byListing.get(key)
    if (group) group.push(price)
    else byListing.set(key, [price])
  }
  return listings.map((row) => {
    const slug = slugOf.get(row.pro_id) ?? row.pro_id
    const variants = byListing.get(`${row.pro_id}:${row.template_id}`) ?? []
    return {
      id: `${slug}:${row.template_id}`,
      proId: slug,
      templateId: row.template_id,
      active: Boolean(row.active),
      prices: Object.fromEntries(variants.map((p) => [p.variant_id, p.price])),
      notes: Object.fromEntries(variants.filter((p) => p.note).map((p) => [p.variant_id, String(p.note)])),
    }
  })
}

/** Populate freshly loaded spa profiles in one pass over their working hours. */
export function attachSpaHours(pros: readonly Pro[], hours: readonly Row[]) {
  const spas = new Map<string, NonNullable<Pro["openingHours"]>>()
  for (const pro of pros) {
    if (pro.kind !== "spa") continue
    pro.openingHours = []
    spas.set(pro.uuid, pro.openingHours)
  }
  for (const h of hours) {
    spas.get(h.pro_id)?.push({ weekday: Number(h.weekday), startMin: Number(h.start_min), endMin: Number(h.end_min) })
  }
}
