import { readPages, getTemplate, type CategoryId } from "@/shared"
import { supabase, type Row } from "./supabase"

export interface Account {
  id: string
  fullName: string
  /** Added or changed by the owner through set_my_phone(). */
  phone: string
  activeRole: "customer" | "pro"
  email: string
}

export interface Address {
  id: string
  label: string
  city: string
  district: string
  detail: string
  note: string
  lat: number | null
  lng: number | null
  isDefault: boolean
}

export interface MeData {
  account: Account | null
  addresses: Address[]
  /** Work database ids. */
  savedWorkIds: string[]
  /** Freelancer database ids. */
  followedProIds: string[]
  unreadNotifications: number
  unreadMessages: number
  /** Categories of services this person has booked, for "Dành cho bạn". */
  bookedCategories: CategoryId[]
}

export const emptyMe: MeData = {
  account: null,
  addresses: [],
  savedWorkIds: [],
  followedProIds: [],
  unreadNotifications: 0,
  unreadMessages: 0,
  bookedCategories: [],
}

export async function loadUnread(uid: string) {
  const [notes, messages] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("account_id", uid).is("read_at", null),
    // Row level security limits this to threads the caller is part of.
    supabase.from("messages").select("id", { count: "exact", head: true }).is("read_at", null).neq("sender_id", uid),
  ])
  return {
    unreadNotifications: notes.error ? null : notes.count,
    unreadMessages: messages.error ? null : messages.count,
  }
}

/** A failed read must not replace that part of the account with an empty list. */
export async function loadMe(uid: string, email: string): Promise<Partial<MeData>> {
  const [account, addresses, saved, follows, booked] = await Promise.all([
    supabase.from("accounts").select("id, full_name, phone, active_role").eq("id", uid).maybeSingle(),
    supabase.from("addresses").select("id, label, city, district, detail, note, lat, lng, is_default").eq("account_id", uid).order("created_at"),
    readPages(() => supabase.from("saved_works").select("work_id").eq("account_id", uid), ["work_id"]),
    readPages(() => supabase.from("follows").select("pro_id").eq("account_id", uid), ["pro_id"]),
    supabase.from("bookings").select("template_id").eq("customer_id", uid).limit(50),
  ])

  const a = account.data as Row | null
  const patch: Partial<MeData> = {}
  if (!account.error) {
    patch.account = a ? {
      id: a.id,
      fullName: a.full_name || "Bạn",
      phone: a.phone ?? "",
      activeRole: a.active_role === "pro" ? "pro" : "customer",
      email,
    } : null
  }
  if (addresses.data) {
    patch.addresses = (addresses.data as Row[]).map((r) => ({
      id: r.id,
      label: r.label ?? "",
      city: r.city,
      district: r.district,
      detail: r.detail ?? "",
      note: r.note ?? "",
      lat: typeof r.lat === "number" ? r.lat : null,
      lng: typeof r.lng === "number" ? r.lng : null,
      isDefault: Boolean(r.is_default),
    }))
  }
  if (saved.data) patch.savedWorkIds = (saved.data as Row[]).map((r) => r.work_id)
  if (follows.data) patch.followedProIds = (follows.data as Row[]).map((r) => r.pro_id)
  if (booked.data) {
    patch.bookedCategories = (booked.data as Row[])
      .map((r) => getTemplate(r.template_id)?.category)
      .filter((c): c is CategoryId => Boolean(c))
  }
  return patch
}

export interface NotificationItem {
  id: string
  title: string
  body: string
  link: string | null
  readAt: string | null
  createdAt: string
}

export async function listNotifications(uid: string): Promise<NotificationItem[]> {
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, title, body, link, read_at, created_at")
    .eq("account_id", uid)
    .order("created_at", { ascending: false })
    .limit(50)
  if (error) throw new Error("Không tải được thông báo.")
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    title: r.title ?? "",
    body: r.body ?? "",
    link: r.link ?? null,
    readAt: r.read_at ?? null,
    createdAt: r.created_at,
  }))
}

/** Same write as the web's markNotificationsRead(): the owner stamps their own rows. */
export async function markNotificationsRead(uid: string) {
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("account_id", uid).is("read_at", null)
}
