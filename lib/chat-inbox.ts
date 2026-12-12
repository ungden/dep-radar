import { isLocationBody, LOCATION_PREVIEW } from "./chat-location"

// Both apps use the same query with their own Supabase client and session.
interface InboxFilters {
  or(filters: string): this
  order(column: string, options: { ascending: boolean; referencedTable?: string }): this
  limit(count: number, options: { referencedTable: string }): this
  is(column: string, value: null): this
  neq(column: string, value: string): this
}

export function inboxQuery<T extends InboxFilters>(threads: { select(columns: string): T }, uid: string, withStatus = true): T {
  // Keep the customer's public name on the thread. Joining accounts would
  // require access to a private row that also holds their phone number.
  // Alias *both* embeds so PostgREST never orders or limits the count.
  return threads
    .select(`
      id, customer_id, pro_id, booking_id, customer_name, last_message_at,${withStatus ? " chat_status," : ""}
      pro:pros!threads_pro_id_fkey (slug, display_name, avatar_path),
      latest:messages (body, image_paths), unread:messages (count)
    `)
    .or(`customer_id.eq.${uid},pro_id.eq.${uid}`)
    .order("created_at", { referencedTable: "latest", ascending: false })
    .order("id", { referencedTable: "latest", ascending: false })
    .limit(1, { referencedTable: "latest" })
    .is("unread.read_at", null)
    .neq("unread.sender_id", uid)
}

export function inboxPreview(latest?: { body: string; image_paths: string[] }[]) {
  const message = latest?.[0]
  if (!message) return ""
  if (isLocationBody(message.body)) return LOCATION_PREVIEW
  return message.body || (message.image_paths.length ? "Đã gửi ảnh" : "")
}
