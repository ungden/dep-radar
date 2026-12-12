import * as Crypto from "expo-crypto"
import { inboxPreview, inboxQuery, messagePage, readPages, signChatImages, type ChatPage, type ChatCursor, type ChatStatus } from "@/shared"
import { imageUrl } from "./links"
import { one, rpc, supabase, type Row } from "./supabase"

/** Same reads and RPCs as lib/api/chat.ts. */
export interface ThreadSummary {
  id: string
  otherName: string
  otherAvatar?: string
  /** The other side is the Artist: they get the default picture until they add one. */
  otherIsArtist: boolean
  proSlug: string
  bookingId: string | null
  lastMessage: string
  lastMessageAt: string
  unread: number
  iAmPro: boolean
  /** The other person's account id, for blocking. */
  otherId: string
  /** From the thread's computed chat_status; null when the server does not have it. */
  chatStatus: ChatStatus | null
}

export interface ChatMessage {
  id: string
  mine: boolean
  body: string
  /** Signed URLs; empty when the private image could not be signed. */
  images: string[]
  hasImages: boolean
  /** A location sent with send_location; null for words and photos. */
  point: { lat: number; lng: number } | null
  createdAt: string
}

const asChatStatus = (v: unknown): ChatStatus | null => (v === "waiting" || v === "open" || v === "closed" ? v : null)

export async function listThreads(uid: string): Promise<ThreadSummary[]> {
  // chat_status is a computed field (20260926100000_match_then_chat.sql): PostgREST returns it only when named.
  let { data, error } = await readPages(() => inboxQuery(supabase.from("threads"), uid), ["-last_message_at", "id"])
  if (error?.code === "42703") ({ data, error } = await readPages(() => inboxQuery(supabase.from("threads"), uid, false), ["-last_message_at", "id"]))
  if (error) throw new Error("Không tải được tin nhắn.")
  return ((data ?? []) as Row[])
    .map((t) => {
      const iAmPro = t.pro_id === uid
      const pro = one(t.pro)
      return {
        id: t.id,
        otherName: String((iAmPro ? t.customer_name : pro.display_name) || "Người dùng"),
        otherAvatar: iAmPro ? undefined : imageUrl(pro.avatar_path, "avatars"),
        otherIsArtist: !iAmPro,
        proSlug: String(pro.slug ?? ""),
        bookingId: t.booking_id ?? null,
        lastMessage: inboxPreview(t.latest),
        lastMessageAt: t.last_message_at,
        unread: t.unread?.[0]?.count ?? 0,
        iAmPro,
        otherId: String(iAmPro ? t.customer_id : t.pro_id),
        chatStatus: asChatStatus(t.chat_status),
      }
    })
    .filter((t) => t.lastMessage !== "")
}

export interface ThreadHeader {
  name: string
  proSlug: string
  /** The freelancer's account id, for booking them again. */
  proId: string
  bookingId: string | null
  /** The booked service, for "Đặt lại". */
  templateId: string | null
  iAmPro: boolean
  otherId: string
  /**
   * 'waiting' (the booking is not accepted yet), 'open' (a live match) or
   * 'closed' (the job ended). Null when the server does not compute it yet;
   * the screen then leaves the box open and send_message decides.
   */
  chatStatus: ChatStatus | null
  /** When it closed; null while waiting or open. */
  closesAt: string | null
  /** When the booking is, for the partner's message confirming it. */
  startsAt: string | null
}

export async function threadHeader(threadId: string, uid: string): Promise<ThreadHeader | null> {
  const base = "pro_id, customer_id, booking_id, customer_name, pro:pros!threads_pro_id_fkey (slug, display_name)"
  // chat_status and closes_at are computed fields (20260926100000_match_then_chat.sql),
  // returned only when selected by name.
  let { data, error } = await supabase
    .from("threads")
    .select(`${base}, chat_status, closes_at, booking:bookings!threads_booking_id_fkey (template_id, starts_at)`)
    .eq("id", threadId)
    .maybeSingle()
  if (error) ({ data } = await supabase.from("threads").select(base).eq("id", threadId).maybeSingle())
  const row = data as Row | null
  if (!row) return null
  const iAmPro = row.pro_id === uid
  const pro = one(row.pro)
  return {
    name: String((iAmPro ? row.customer_name : pro.display_name) || "Người dùng"),
    proSlug: String(pro.slug ?? ""),
    proId: String(row.pro_id),
    bookingId: (row.booking_id ?? null) as string | null,
    templateId: (one(row.booking).template_id ?? null) as string | null,
    startsAt: (one(row.booking).starts_at ?? null) as string | null,
    iAmPro,
    otherId: String(iAmPro ? row.customer_id : row.pro_id),
    chatStatus: asChatStatus(row.chat_status),
    closesAt: (row.closes_at ?? null) as string | null,
  }
}

async function sign(paths: string[]): Promise<Map<string, string>> {
  // The user's own session signs the private photos of both parties.
  return signChatImages(paths, (batch) => supabase.storage.from("chat").createSignedUrls(batch, 60 * 60))
}

export async function listMessages(threadId: string, uid: string, before?: ChatCursor): Promise<ChatPage<ChatMessage>> {
  const { messages: rows, hasOlder } = await messagePage((columns) => supabase.from("messages").select(columns).eq("thread_id", threadId), before)
  const urls = await sign(rows.flatMap((m) => m.image_paths))
  return { messages: rows.map((m) => toMessage(m, uid, urls)), hasOlder }
}

/** A message pushed by Realtime, with its photos signed. */
export async function messageFromRow(m: Row, uid: string): Promise<ChatMessage> {
  const urls = await sign(m.image_paths ?? [])
  return toMessage(m, uid, urls)
}

export function toMessage(m: Row, uid: string, urls: Map<string, string> = new Map()): ChatMessage {
  const paths = (m.image_paths ?? []) as string[]
  return {
    id: m.id,
    mine: m.sender_id === uid,
    body: m.body ?? "",
    images: paths.map((p) => (p.startsWith("http") ? p : urls.get(p))).filter((u): u is string => Boolean(u)),
    hasImages: paths.length > 0,
    point: typeof m.lat === "number" && typeof m.lng === "number" ? { lat: m.lat, lng: m.lng } : null,
    createdAt: m.created_at,
  }
}

/** Photos per message and bytes per photo, as send_message and the `chat` bucket allow. */
export const CHAT_MAX_PHOTOS = 6
const CHAT_MAX_BYTES = 5 * 1024 * 1024

/**
 * A photo for a message, already re-encoded to JPEG by reencodePhoto() (no
 * EXIF, so no GPS). Private bucket, under the sender's own folder:
 * send_message accepts only `<uid>/<uuid>.jpg`. Returns the storage path.
 */
export async function uploadChatPhoto(uid: string, jpegUri: string): Promise<string> {
  const body = await (await fetch(jpegUri)).arrayBuffer()
  if (body.byteLength > CHAT_MAX_BYTES) throw new Error("Ảnh quá lớn (tối đa 5 MB).")
  const path = `${uid}/${Crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from("chat").upload(path, body, { contentType: "image/jpeg", cacheControl: "0", upsert: false })
  if (error) throw new Error("Tải ảnh lên không thành công, thử lại nhé.")
  return path
}

/**
 * send_message. Only an open chat (a live match) takes messages; its refusals
 * (not accepted yet, job ended) are written for people. It still returns a
 * boolean for older builds, always false now: nothing is hidden.
 */
export async function sendMessage(threadId: string, body: string, imagePaths: string[] = []): Promise<{ ok: true } | { ok: false; error: string }> {
  const text = body.trim().slice(0, 2000)
  if (!text && !imagePaths.length) return { ok: false, error: "Nhập tin nhắn." }
  const res = await rpc<boolean | null>("send_message", { p_thread: threadId, p_body: text, p_image_paths: imagePaths.slice(0, CHAT_MAX_PHOTOS) })
  return res.ok ? { ok: true } : { ok: false, error: res.error === "Có lỗi xảy ra, vui lòng thử lại." ? "Không gửi được tin nhắn." : res.error }
}

/** send_location: the same rules as a message; the database rounds the point. */
export async function sendLocation(threadId: string, lat: number, lng: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await rpc<string>("send_location", { p_thread: threadId, p_lat: lat, p_lng: lng })
  return res.ok ? { ok: true } : { ok: false, error: res.error === "Có lỗi xảy ra, vui lòng thử lại." ? "Không gửi được vị trí." : res.error }
}

/** For the partner: completed bookings of this customer, with them and overall. Null when the server has no answer. */
export async function customerHistory(threadId: string): Promise<{ withMe: number; overall: number } | null> {
  const res = await rpc<{ with_me: number; overall: number }[]>("customer_history", { p_thread: threadId })
  const row = res.ok ? res.data?.[0] : null
  return row ? { withMe: row.with_me, overall: row.overall } : null
}

export const markThreadRead = (threadId: string, messageId: string) =>
  rpc("mark_thread_read_through", { p_thread: threadId, p_message: messageId })

/**
 * The conversation of a booking the freelancer accepted (confirmed or in
 * progress). No chat before a match: open_thread refuses a profile or a
 * pending booking. (An accepted casting call has one without a booking.)
 */
export const openThread = (proUuid: string, bookingId: string | null) =>
  rpc<string>("open_thread", { p_pro: proUuid, p_booking: bookingId ?? undefined })

/** Ids of the caller's threads (row level security limits the read), for a filtered Realtime listener. */
export async function myThreadIds(uid: string): Promise<string[]> {
  const { data } = await readPages(() => supabase.from("threads").select("id")
    .or(`customer_id.eq.${uid},pro_id.eq.${uid}`), ["id"])
  return ((data ?? []) as Row[]).map((t) => String(t.id))
}

/** New messages in one thread, pushed by Supabase Realtime (the web's chat uses the same publication). */
export function subscribeThread(threadId: string, onInsert: (row: Row) => void) {
  const channel = supabase
    .channel(`thread:${threadId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `thread_id=eq.${threadId}` }, (payload) =>
      onInsert(payload.new as Row),
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

/**
 * The conversation open on screen, so a push about it is not shown on top of
 * it (data/push.ts reads this).
 */
let openThreadId: string | null = null
export const setOpenThread = (id: string | null) => {
  openThreadId = id
}
export const isThreadOpen = (id: string) => openThreadId === id
