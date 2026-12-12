"use server"

import { revalidatePath } from "next/cache"
import { authUser, supabaseAdmin, supabaseServer } from "@/lib/supabase/server"
import { readPages } from "@/lib/read-pages"
import { messagePage, signChatImages, type ChatCursor, type ChatPage } from "@/lib/chat-history"
import { inboxPreview, inboxQuery } from "@/lib/chat-inbox"
import { bookingChatOpen, type ChatStatus } from "@/lib/connection"
import type { ActionResult } from "./actions"
import { GENERIC, messageFor, orLegacy } from "./errors"

/**
 * Messaging between a customer and a freelancer who are matched: a booking the
 * freelancer accepted (or a request they took), or an accepted casting call.
 * There is no conversation before that, from a profile or anywhere else.
 *
 * The conversation ends with the job (threads.chat_status, see
 * supabase/migrations/20260926100000_match_then_chat.sql): the history stays,
 * the box to write in goes.
 */

export interface ThreadSummary {
  id: string
  /** Account id of the other person, for blocking. */
  otherId: string
  otherName: string
  otherAvatar: string | null
  /** The freelancer's slug, for linking to their profile. */
  proSlug: string
  bookingId: string | null
  lastMessage: string
  lastMessageAt: string
  unread: number
  iAmPro: boolean
  /** Whether messages can still be written. */
  chatStatus: ChatStatus
}

export interface ChatMessage {
  id: string
  mine: boolean
  body: string
  images: string[]
  /** A location sent with send_location; null for words and photos. */
  point: { lat: number; lng: number } | null
  createdAt: string
}

const one = (v: unknown) => (Array.isArray(v) ? ((v[0] ?? {}) as Record<string, unknown>) : ((v ?? {}) as Record<string, unknown>))

export async function listThreads(): Promise<ThreadSummary[]> {
  const supabase = await supabaseServer()
  const user = await authUser()
  if (!user) return []
  const me = user.id

  const [{ data, error }, { data: blocks }] = await Promise.all([
    orLegacy((legacy) => readPages(() => inboxQuery(supabase.from("threads"), me, !legacy), ["-last_message_at", "id"])),
    readPages(() => supabase.from("user_blocks").select("blocked").eq("blocker", me), ["blocked"]),
  ])
  if (error) {
    console.error("listThreads failed:", error.message)
    return []
  }
  // Someone you blocked is out of your inbox; unblocking brings them back.
  const blocked = new Set((blocks ?? []).map((b) => b.blocked))

  const rows = (data ?? []) as unknown as Row[]
  const legacyStatus = await legacyChatStatus(supabase, rows)
  return rows
    .map((t) => {
      const iAmPro = t.pro_id === me
      const pro = one(t.pro)
      return {
        id: t.id,
        otherId: iAmPro ? t.customer_id : t.pro_id,
        otherName: String((iAmPro ? t.customer_name : pro.display_name) ?? "Người dùng"),
        otherAvatar: (iAmPro ? null : pro.avatar_path) as string | null,
        proSlug: String(pro.slug ?? ""),
        bookingId: t.booking_id,
        lastMessage: inboxPreview(t.latest),
        lastMessageAt: t.last_message_at,
        unread: t.unread?.[0]?.count ?? 0,
        iAmPro,
        chatStatus: statusOf(t, legacyStatus),
      }
    })
    // A thread nobody has written in yet is noise in the inbox.
    .filter((t) => t.lastMessage !== "" && !blocked.has(t.otherId))
}

export async function listMessages(threadId: string, before?: ChatCursor): Promise<ChatPage<ChatMessage>> {
  const supabase = await supabaseServer()
  const user = await authUser()
  if (!user) return { messages: [], hasOlder: false }
  const { messages: data, hasOlder } = await messagePage((columns) => supabase.from("messages").select(columns).eq("thread_id", threadId), before)
  const paths = data.flatMap((m) => m.image_paths)
  let admin: ReturnType<typeof supabaseAdmin> | undefined
  const urls = await signChatImages(paths, (batch) => {
    admin ??= supabaseAdmin()
    return admin.storage.from("chat").createSignedUrls(batch, 5 * 60)
  })

  const messages = data.map((m) => ({
    id: m.id,
    mine: m.sender_id === user.id,
    body: m.body ?? "",
    images: m.image_paths.map((path) => (path.startsWith("http") ? path : urls.get(path))).filter((url): url is string => Boolean(url)),
    point: typeof m.lat === "number" && typeof m.lng === "number" ? { lat: m.lat, lng: m.lng } : null,
    createdAt: m.created_at,
  }))
  return { messages, hasOlder }
}

export interface ThreadHeader {
  name: string
  /** Account id of the other person, for blocking and reporting. */
  otherId: string
  proSlug: string
  bookingId: string | null
  iAmPro: boolean
  /** When the booking is, for the partner's message confirming it. */
  startsAt: string | null
  /** 'waiting' until the freelancer accepts, 'open' while matched, then 'closed'. */
  chatStatus: ChatStatus
}

type Row = Record<string, any>
type Supabase = Awaited<ReturnType<typeof supabaseServer>>

const CHAT_STATUSES: ChatStatus[] = ["waiting", "open", "closed"]

/**
 * Before the match-then-chat migration the database has no chat_status: read
 * the bookings' own status instead, by the same rule (lib/connection.ts). A
 * thread without a booking was a question before booking, which is closed now.
 */
async function legacyChatStatus(supabase: Supabase, rows: Row[]): Promise<Map<string, ChatStatus> | null> {
  if (!rows.length || rows.some((r) => "chat_status" in r)) return null
  const ids = [...new Set(rows.map((r) => r.booking_id).filter(Boolean))] as string[]
  const status = new Map<string, ChatStatus>()
  if (!ids.length) return status
  const { data } = await supabase.from("bookings").select("id, status").in("id", ids)
  for (const b of data ?? []) {
    status.set(b.id, bookingChatOpen(b.status) ? "open" : b.status === "pending" ? "waiting" : "closed")
  }
  return status
}

function statusOf(row: Row, legacy: Map<string, ChatStatus> | null): ChatStatus {
  if (!legacy) return CHAT_STATUSES.includes(row.chat_status) ? row.chat_status : "closed"
  return (row.booking_id && legacy.get(row.booking_id)) || "closed"
}

/** Who the caller is talking to, and until when, for the conversation header. */
export async function threadHeader(threadId: string): Promise<ThreadHeader | null> {
  const supabase = await supabaseServer()
  const user = await authUser()
  if (!user) return null
  // chat_status is computed by the database (a PostgREST computed field), and
  // missing until the match-then-chat migration is in.
  const { data } = await orLegacy((legacy) =>
    supabase
      .from("threads")
      .select(`
        customer_id, pro_id, booking_id, customer_name,${legacy ? "" : " chat_status,"}
        pro:pros!threads_pro_id_fkey (slug, display_name),
        booking:bookings!threads_booking_id_fkey (starts_at)
      `)
      .eq("id", threadId)
      .maybeSingle(),
  )
  if (!data) return null
  const row = data as unknown as Row
  const iAmPro = row.pro_id === user.id
  const pro = one(row.pro)
  return {
    name: String((iAmPro ? row.customer_name : pro.display_name) ?? "Người dùng"),
    otherId: String(iAmPro ? row.customer_id : row.pro_id),
    proSlug: String(pro.slug ?? ""),
    bookingId: (row.booking_id as string | null) ?? null,
    iAmPro,
    startsAt: (one(row.booking).starts_at as string | null) ?? null,
    chatStatus: statusOf(row, await legacyChatStatus(supabase, [row])),
  }
}

export async function openThread(proId: string, bookingId?: string | null): Promise<ActionResult<string>> {
  const supabase = await supabaseServer()
  // URLs carry a slug; the RPC needs the row id.
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(proId)
  let pro = proId
  if (!isUuid) {
    const { data } = await supabase.from("pros").select("id").eq("slug", proId).maybeSingle()
    if (!data) return { ok: false, error: "Không tìm thấy chuyên viên." }
    pro = data.id
  }
  const { data, error } = await supabase.rpc("open_thread", { p_pro: pro, p_booking: bookingId ?? undefined })
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: data as unknown as string }
}

/**
 * Sends one message. A refusal (not accepted yet, the job has ended, a block)
 * comes back as the database's own sentence.
 */
export async function sendMessage(threadId: string, body: string, images: string[] = []): Promise<ActionResult> {
  const supabase = await supabaseServer()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return { ok: false, error: "Cần đăng nhập." }
  if (!body.trim() && images.length === 0) return { ok: false, error: "Nhập tin nhắn." }
  const { error } = await supabase.rpc("send_message", {
    p_thread: threadId,
    p_body: body.trim().slice(0, 2000),
    p_image_paths: images,
  })
  if (error) {
    const message = messageFor(error)
    return { ok: false, error: message === GENERIC ? "Không gửi được tin nhắn." : message }
  }
  revalidatePath(`/tin-nhan/${threadId}`)
  revalidatePath("/tin-nhan")
  return { ok: true, data: undefined }
}

/**
 * Sends where the caller is, read from their browser with their consent. The
 * same rules as a message (send_location checks them); the database rounds it.
 */
export async function sendLocation(threadId: string, lat: number, lng: number): Promise<ActionResult> {
  const supabase = await supabaseServer()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return { ok: false, error: "Cần đăng nhập." }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, error: "Vị trí không hợp lệ." }
  const { error } = await supabase.rpc("send_location", { p_thread: threadId, p_lat: lat, p_lng: lng })
  if (error) {
    const message = messageFor(error)
    return { ok: false, error: message === GENERIC ? "Không gửi được vị trí." : message }
  }
  revalidatePath(`/tin-nhan/${threadId}`)
  revalidatePath("/tin-nhan")
  return { ok: true, data: undefined }
}

/**
 * Stamp the other side's messages as read. This goes through an RPC rather than
 * an update, because the row belongs to the other person: the function touches
 * read_at and nothing else, which a row-level policy could not guarantee.
 */
/** For the partner: completed bookings of this customer, with them and overall. */
export async function customerHistory(threadId: string): Promise<{ withMe: number; overall: number } | null> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("customer_history", { p_thread: threadId })
  const row = error ? null : data?.[0]
  return row ? { withMe: row.with_me, overall: row.overall } : null
}

export async function markThreadRead(threadId: string, messageId: string): Promise<boolean> {
  const supabase = await supabaseServer()
  const { error } = await supabase.rpc("mark_thread_read_through", { p_thread: threadId, p_message: messageId })
  return !error
}
