interface MessageRow {
  id: string
  sender_id: string
  body: string
  image_paths: string[]
  created_at: string
  lat?: number | null
  lng?: number | null
}

interface MessageQuery extends PromiseLike<{ data: unknown[] | null; error: { code: string } | null }> {
  order(column: string, options: { ascending: boolean }): this
  limit(count: number): this
  or(filters: string): this
}

const PAGE_SIZE = 1000 // supabase/config.toml api.max_rows
const COLUMNS = "id, sender_id, body, image_paths, created_at"

/**
 * Read newest first and walk backwards by key. New arrivals cannot shift a
 * page boundary. Keep Postgres timestamp precision, including microseconds.
 * Never return a partial history on failure: opening the thread marks it read.
 */
export async function readMessageHistory(select: (columns: string) => MessageQuery, limit = Infinity) {
  const history: MessageRow[] = []
  let columns = COLUMNS + ", lat, lng"
  for (;;) {
    const cursor = history.at(-1)
    const take = Math.min(PAGE_SIZE, limit - history.length)
    const query = select(columns)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(take)
    if (cursor) {
      query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
    }
    const { data, error } = await query
    if (error?.code === "42703" && columns !== COLUMNS) {
      // Before 20261015100000 there was no location on a message.
      columns = COLUMNS
      continue
    }
    if (error || !data) throw new Error("Không tải được tin nhắn.")
    const page = data as MessageRow[]
    if (cursor && page.at(-1)?.id === cursor.id) throw new Error("Không tải được tin nhắn.")
    history.push(...page)
    if (data.length < take || history.length >= limit) return history.reverse()
  }
}

export type ChatCursor = { id: string; createdAt: string }
export interface ChatPage<T> {
  messages: T[]
  hasOlder: boolean
}

const VISIBLE = 60

/** Fetch one extra row to decide whether to show the older-messages button.
 * Only the visible batch is signed. Keep the DB timestamp verbatim. */
export async function messagePage(select: (columns: string) => MessageQuery, before?: ChatCursor) {
  if (before && (!/^[a-f0-9-]{36}$/i.test(before.id) || !/^\d{4}-\d{2}-\d{2}T[0-9:.+-]{8,30}Z?$/.test(before.createdAt))) {
    throw new Error("Mốc tin nhắn không hợp lệ.")
  }
  const rows = await readMessageHistory((columns) => {
    const query = select(columns)
    if (before) query.or(`created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`)
    return query
  }, VISIBLE + 1)
  return { messages: rows.slice(-VISIBLE), hasOlder: rows.length > VISIBLE }
}

/** Keep earlier pages only if the latest read overlaps them. If access was
 * revoked or there is a gap, the new snapshot replaces the old window. */
export function refreshChat<T extends ChatCursor>(previous: ChatPage<T>, latest: ChatPage<T>): ChatPage<T> {
  if (!latest.hasOlder || !latest.messages.length) return latest
  const start = previous.messages.findIndex((m) => m.id === latest.messages[0].id)
  if (start <= 0) return latest
  return { messages: previous.messages.slice(0, start).concat(latest.messages), hasOlder: previous.hasOlder }
}

export function prependChat<T extends ChatCursor>(current: ChatPage<T>, before: ChatCursor, older: ChatPage<T>): ChatPage<T> {
  if (current.messages[0]?.id !== before.id) return current
  return { messages: older.messages.concat(current.messages), hasOlder: older.hasOlder }
}

/** Sign each private path once, retaining text and other photos if a batch fails. */
export async function signChatImages(
  paths: string[],
  sign: (batch: string[]) => Promise<{ data: { path: string | null; signedUrl: string | null }[] | null }>,
) {
  const unique = [...new Set(paths.filter((path) => !path.startsWith("http")))]
  const urls = new Map<string, string>()
  const batchSize = 100
  for (let i = 0; i < unique.length; i += batchSize) {
    const { data } = await sign(unique.slice(i, i + batchSize)).catch(() => ({ data: null }))
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl)
    }
  }
  return urls
}
