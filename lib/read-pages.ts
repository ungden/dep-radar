// Match supabase/config.toml api.max_rows. Each query must be a fresh builder:
// Supabase mutates filter and order parameters in place.
const PAGE_SIZE = 1000
type ReadError = { message: string; code?: string }
type Result<T> = { data: T[] | null; error: ReadError | null }
interface Query<T> extends PromiseLike<Result<T>> {
  order(column: string, options: { ascending: boolean }): unknown
  or(expression: string): unknown
  limit(size: number): unknown
}

// Sort columns must be non-null and end in a unique key. Prefix descending
// columns with "-". Keys are constants, never column names from a request.
export type PageOrder = readonly [string, ...string[]]
export const catalogOrder = {
  pros: ["id"],
  works: ["sort_order", "id"],
  reviews: ["-created_at", "booking_id"],
  listings: ["pro_id", "template_id"],
  prices: ["pro_id", "template_id", "variant_id"],
  hours: ["pro_id", "weekday", "start_min"],
  stats: ["work_id"],
} as const satisfies Record<string, PageOrder>

/** A strict lexicographic comparison, including ties across composite keys. */
function after(row: unknown, keys: { column: string; ascending: boolean }[]) {
  const equal: string[] = []
  const clauses = []
  for (const { column, ascending } of keys) {
    const value = (row as Record<string, unknown>)[column]
    if (typeof value !== "string" && typeof value !== "number") return null
    // PostgREST quoted literals preserve timestamps, punctuation and quotes.
    const literal = JSON.stringify(value)
    const comparison = column + (ascending ? ".gt." : ".lt.") + literal
    clauses.push(equal.length ? "and(" + [...equal, comparison].join(",") + ")" : comparison)
    equal.push(column + ".eq." + literal)
  }
  return clauses.join(",")
}

/** Keep caller filters and RLS on every page. Never publish a partial result
 * as a successful fetch or replace a good offline cache with a truncated one. */
export async function readPages<T>(build: () => Query<T>, order: PageOrder, limit = Infinity): Promise<Result<T>> {
  const keys = order.map((key) => ({ column: key.replace(/^-/, ""), ascending: !key.startsWith("-") }))
  const rows: T[] = []
  let cursor: string | null = null
  while (rows.length < limit) {
    const size = Math.min(PAGE_SIZE, limit - rows.length)
    const query = build()
    for (const { column, ascending } of keys) query.order(column, { ascending })
    if (cursor) query.or(cursor)
    query.limit(size)
    const { data, error } = await query
    if (error || !data) return { data: null, error: error ?? { message: "Empty page response" } }
    rows.push(...data)
    if (data.length < size || rows.length >= limit) break
    const next = after(data[data.length - 1], keys)
    if (!next || next === cursor) return { data: null, error: { message: "Invalid pagination cursor" } }
    cursor = next
  }
  return { data: rows, error: null }
}
