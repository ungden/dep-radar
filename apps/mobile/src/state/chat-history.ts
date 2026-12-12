type Message = { id: string; createdAt: string }

// Postgres compares (created_at, id). Date.parse drops sub-millisecond digits,
// and Realtime and PostgREST can express the same instant in different zones.
function compare(a: Message, b: Message) {
  const millis = Date.parse(a.createdAt) - Date.parse(b.createdAt)
  if (millis) return millis
  const micros = (iso: string) => Number((iso.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6))
  return micros(a.createdAt) - micros(b.createdAt) || (a.id < b.id ? -1 : a.id === b.id ? 0 : 1)
}

/** Realtime photos may finish signing after a later text message. Only merge
 * arrivals from this read, never an old snapshot with potentially revoked rows. */
export function withArrivals<T extends Message>(history: T[], arrivals: T[]) {
  if (!arrivals.length) return history
  if (arrivals.length === 1 && history.some((message) => message.id === arrivals[0].id)) return history
  if (arrivals.length === 1 && (!history.length || compare(arrivals[0], history[history.length - 1]) >= 0)) {
    return history.concat(arrivals)
  }
  const ids = new Set(history.map((message) => message.id))
  const added = arrivals.filter((message) => {
    if (ids.has(message.id)) return false
    ids.add(message.id)
    return true
  })
  if (!added.length) return history
  return history.concat(added).sort(compare)
}
