"use server"

import { revalidatePath } from "next/cache"
import { backendEnabled } from "@/lib/supabase/env"
import { randomInt } from "node:crypto"
import { cache } from "react"
import { authUser, supabaseAdmin, supabaseServer } from "@/lib/supabase/server"
import { categoryLabel, getTemplate, getVariant } from "@/lib/catalog"
import { hoursSummary } from "@/lib/ai/verdict"
import type { CategoryId } from "@/lib/types"
import { localDate, localTime, todayISO } from "@/lib/utils"
import type { ActionResult } from "./actions"
import { messageFor, orLegacy } from "./errors"

/**
 * The operations desk. Reads go through row level security with the admin
 * policies, writes through RPCs that check `is_admin()` themselves, so an admin
 * page rendered to the wrong person still cannot do anything.
 */

export interface PendingCheck {
  id: string
  proId: string
  proSlug: string
  proName: string
  nameOnCard: string | null
  nameMatches: boolean | null
  samePerson: string | null
  confidence: number | null
  reason: string | null
  createdAt: string
  /** The kept photos (front, back, portrait holding the card), as links valid for 15 minutes. */
  photos: { label: string; url: string }[]
}

export interface AdminPro {
  id: string
  slug: string
  name: string
  city: string
  district: string
  identity: string
  published: boolean
  suspended: boolean
  acceptingJobs: boolean
  completedJobs: number
  rating: number
  ratingCount: number
  wallet: number
  /** The code on their fee transfers ("DEPAB23CD"); null before the match-then-chat migration. */
  payCode: string | null
  reviewStatus: "draft" | "pending" | "approved" | "changes_requested" | "rejected"
  reviewNote: string | null
  createdAt: string
}

export interface AdminBooking {
  mismatch: boolean
  id: string
  status: string
  date: string
  time: string
  proName: string
  proSlug: string
  customerName: string
  total: number
  serviceLabel: string
  createdAt: string
  /** A pending booking the partner has to accept by then (expire_stale_bookings closes it after). */
  confirmBy: string | null
  atHome: boolean
  district: string
}

export interface AdminReport {
  id: string
  reason: string
  detail: string
  status: string
  createdAt: string
  reporter: string
  bookingId: string | null
  resolution: string | null
  /** A disputed no-show: the travel-fee compensation waiting for a decision (decide_no_show_compensation). */
  claim: { id: string; amount: number } | null
  /** Who the report is about, when it names someone. */
  target: string | null
  targetId: string | null
  /** The post or the review it is about, to read and act on from the report. */
  work: { id: string; slug: string; title: string; photo: string | null; video: boolean; hidden: boolean; proName: string } | null
  review: { bookingId: string; rating: number; body: string; author: string; hidden: boolean } | null
  staffQuestion: string | null
  updatedAt: string
  /** Photos and clips from the reporter, signed for an hour (private evidence bucket). */
  evidence: { path: string; url: string; video: boolean }[]
}

const row = (v: unknown) => (Array.isArray(v) ? ((v[0] ?? {}) as Record<string, unknown>) : ((v ?? {}) as Record<string, unknown>))

/** Asked once per request: the page and several reads below all check. */
const adminCheck = cache(async (): Promise<boolean> => {
  // Nobody is an admin of a database that is not configured.
  if (!backendEnabled) return false
  const user = await authUser()
  if (!user) return false
  const supabase = await supabaseServer()
  const { data } = await supabase.from("accounts").select("is_admin").eq("id", user.id).maybeSingle()
  return Boolean(data?.is_admin)
})

export async function isAdmin(): Promise<boolean> {
  return adminCheck()
}

export async function pendingChecks(): Promise<PendingCheck[]> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase
    .from("identity_checks")
    .select(`
      id, pro_id, status, name_on_card, name_matches, same_person, confidence, reject_reason, created_at, image_paths,
      pros!identity_checks_pro_id_fkey (slug, display_name)
    `)
    .eq("status", "pending")
    .order("created_at")
  if (error) {
    console.error("pendingChecks failed:", error.message)
    return []
  }
  // The identity bucket has no policies: only the service role can sign links, and only for an admin.
  const admin = data?.length && (await isAdmin()) ? supabaseAdmin() : null
  const LABEL: Record<string, string> = { front: "Mặt trước", back: "Mặt sau", selfie: "Chân dung cầm CCCD" }
  return Promise.all(
    (data ?? []).map(async (r) => {
      const pro = row(r.pros)
      const paths: string[] = r.image_paths ?? []
      const signed = admin && paths.length ? await admin.storage.from("identity").createSignedUrls(paths, 15 * 60) : null
      return {
        id: r.id,
        proId: r.pro_id,
        proSlug: String(pro.slug ?? ""),
        proName: String(pro.display_name ?? "Chuyên viên"),
        nameOnCard: r.name_on_card,
        nameMatches: r.name_matches,
        samePerson: r.same_person,
        confidence: r.confidence === null ? null : Number(r.confidence),
        reason: r.reject_reason,
        createdAt: r.created_at,
        photos: (signed?.data ?? [])
          .flatMap((s) =>
            s.signedUrl ? [{ label: LABEL[(s.path ?? "").split("/").pop()?.replace(".jpg", "") ?? ""] ?? "Ảnh", url: s.signedUrl }] : [],
          ),
      }
    }),
  )
}

export async function adminPros(): Promise<AdminPro[]> {
  const supabase = await supabaseServer()
  const [{ data: rows, error }, { data: ledger }] = await Promise.all([
    orLegacy((legacy) =>
      supabase
        .from("pros")
        .select(
          `id, slug, display_name, city, district, identity_status, published, suspended_at, accepting_jobs, completed_jobs, rating_avg, rating_count, review_status, review_note, created_at${legacy ? "" : ", pay_code"}`,
        )
        .order("created_at", { ascending: false }),
    ),
    supabase.from("wallet_entries").select("pro_id, amount"),
  ])
  const data = rows as Record<string, any>[] | null
  if (error) {
    console.error("adminPros failed:", error.message)
    return []
  }
  const balances = new Map<string, number>()
  for (const entry of ledger ?? []) {
    balances.set(entry.pro_id, (balances.get(entry.pro_id) ?? 0) + entry.amount)
  }
  return (data ?? []).map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.display_name,
    city: p.city,
    district: p.district,
    identity: p.identity_status,
    published: p.published,
    suspended: Boolean(p.suspended_at),
    acceptingJobs: p.accepting_jobs,
    completedJobs: p.completed_jobs,
    rating: Number(p.rating_avg),
    ratingCount: p.rating_count,
    wallet: balances.get(p.id) ?? 0,
    payCode: p.pay_code ?? null,
    reviewStatus: p.review_status ?? "draft",
    reviewNote: p.review_note ?? null,
    createdAt: p.created_at,
  }))
}

/** "Gội đầu dưỡng sinh · 60 phút" from the catalogue, the raw ids when the catalogue no longer has them. */
function serviceName(templateId: string, variantId: string) {
  const template = getTemplate(templateId)
  if (!template) return `${templateId} · ${variantId}`
  const variant = getVariant(templateId, variantId)
  return variant && template.variants.length > 1 ? `${template.name} · ${variant.label}` : template.name
}

export async function adminBookings(filter: string, q: string, from: string, to: string, offset: number, id?: string): Promise<AdminBooking[]> {
  const db = await supabaseServer()
  const { data, error } = await db.rpc("desk_operations" as never, { p_action: "visits", p: { filter, q, from, to, offset, id } } as never)
  if (error) throw new Error(messageFor(error))
  return ((data ?? []) as Record<string, string>[]).map((b) => ({
    id: b.id, status: b.status, date: localDate(b.starts_at), time: localTime(b.starts_at),
    proName: b.provider || "—", proSlug: b.slug, customerName: b.customer || "—",
    total: Number(b.total), serviceLabel: b.labels, createdAt: b.created_at, confirmBy: b.confirm_by,
    atHome: Boolean(b.at_home), district: b.district ?? "", mismatch: Boolean(b.mismatch),
  }))
}

export async function reportCounts() {
  const db = await supabaseServer()
  const opts = { head: true, count: "exact" as const }
  const [reports, claims] = await Promise.all([
    db.from("reports").select("id", opts).in("status", ["open","reviewing"]),
    db.from("no_show_compensation_requests").select("id", opts).eq("status","pending").not("dispute_report_id","is",null),
  ])
  if (reports.error || claims.error) throw new Error("Không tải được số báo cáo.")
  return { open: reports.count ?? 0, claims: claims.count ?? 0 }
}

export async function adminReports(filter: string, offset: number): Promise<AdminReport[]> {
  const supabase = await supabaseServer()
  const query = supabase
    .from("reports")
    .select(
      "id, reason, detail, status, created_at, updated_at, booking_id, resolution, staff_question, evidence_paths, target_account_id, accounts!reports_reporter_id_fkey (full_name), target:accounts!reports_target_account_id_fkey (full_name), work:works!reports_work_id_fkey (id, slug, title, image_paths, video_path, hidden_at, pro:pros!works_pro_id_fkey (display_name)), review:reviews!reports_review_booking_id_fkey (booking_id, rating, body, author_name, hidden_at)",
    )
  const filtered = filter === "open" ? query.in("status", ["open", "reviewing"])
    : filter === "closed" ? query.not("status", "in", "(open,reviewing)") : query
  const { data, error } = await filtered.order("created_at", { ascending: false }).order("id").range(offset, offset + 30)
  if (error) throw new Error(messageFor(error))
  const ids = (data ?? []).map((r) => r.id)
  const { data: claims } = ids.length
    ? await supabase.from("no_show_compensation_requests").select("id, amount, dispute_report_id").eq("status", "pending").in("dispute_report_id", ids)
    : { data: [] as { id: string; amount: number; dispute_report_id: string | null }[] }
  const claimOf = new Map((claims ?? []).map((c) => [c.dispute_report_id, { id: c.id, amount: c.amount }]))
  // The evidence bucket opens to the reporter and the staff; the server signs for an admin only.
  const paths = (data ?? []).flatMap((r) => r.evidence_paths ?? [])
  const signed = paths.length && (await isAdmin()) ? await supabaseAdmin().storage.from("evidence").createSignedUrls(paths, 60 * 60) : null
  const url = new Map((signed?.data ?? []).flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as const] : [])))
  return (data ?? []).map((r) => {
    const work = row(r.work)
    const review = row(r.review)
    return {
    id: r.id,
    reason: r.reason,
    detail: r.detail ?? "",
    status: r.status,
    createdAt: r.created_at,
    reporter: String(row(r.accounts).full_name ?? "—"),
    bookingId: r.booking_id,
    resolution: r.resolution,
    claim: claimOf.get(r.id) ?? null,
    target: (row(r.target).full_name as string | undefined) ?? null,
    targetId: r.target_account_id,
    work: work.id
      ? {
          id: String(work.id),
          slug: String(work.slug ?? work.id),
          title: String(work.title ?? ""),
          photo: ((work.image_paths as string[] | null) ?? [])[0] ?? null,
          video: Boolean(work.video_path),
          hidden: Boolean(work.hidden_at),
          proName: String(row(work.pro).display_name ?? "Đối tác"),
        }
      : null,
    review: review.booking_id
      ? { bookingId: String(review.booking_id), rating: Number(review.rating ?? 0), body: String(review.body ?? ""), author: String(review.author_name || "Khách"), hidden: Boolean(review.hidden_at) }
      : null,
    staffQuestion: r.staff_question,
    updatedAt: r.updated_at,
    evidence: (r.evidence_paths ?? []).map((p) => ({ path: p, url: url.get(p) ?? "", video: /\.(mp4|mov|webm)$/i.test(p) })),
    }
  })
}

// Decisions -------------------------------------------------------------------

async function call(fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await supabaseServer()
  const { error } = await supabase.rpc(fn as never, args as never)
  if (error) return { ok: false, error: error.message }
  revalidatePath("/admin")
  return { ok: true, data: undefined }
}

/** Decides a case, then removes its kept photos: they exist only for this decision. */
export async function decideCheck(checkId: string, approve: boolean, reason = "") {
  const supabase = await supabaseServer()
  const { data: before } = await supabase.from("identity_checks").select("image_paths").eq("id", checkId).maybeSingle()
  const result = await call("decide_identity_check", { p_check: checkId, p_approve: approve, p_reason: reason })
  const paths: string[] = before?.image_paths ?? []
  if (result.ok && paths.length) {
    const admin = supabaseAdmin()
    const { error } = await admin.storage.from("identity").remove(paths)
    if (error) console.error("identity photos not removed:", error.message)
    else await admin.from("identity_checks").update({ image_paths: [] }).eq("id", checkId)
  }
  return result
}

/** A disputed no-show: pay the travel-fee compensation to the freelancer, or not. Both sides are told. */
export async function decideNoShowCompensation(requestId: string, approve: boolean, note = "") {
  return call("decide_no_show_compensation", { p_request: requestId, p_approve: approve, p_note: note })
}

export async function setSuspended(proId: string, suspended: boolean, reason = "") {
  return call("set_pro_suspended", { p_pro: proId, p_suspended: suspended, p_reason: reason })
}

export async function setReviewHidden(bookingId: string, hidden: boolean) {
  return call("set_review_hidden", { p_booking: bookingId, p_hidden: hidden })
}

/** One post or clip, off the profile and the feed. The partner is told why. */
export async function setWorkHidden(workId: string, hidden: boolean, reason = "") {
  return call("admin_set_work_hidden", { p_work: workId, p_hidden: hidden, p_reason: reason })
}

/** Ends a booking on behalf of 360dep: both sides read the reason, no fee is charged. */
export async function adminCancelBooking(bookingId: string, reason: string) {
  return call("admin_cancel_booking", { p_booking: bookingId, p_reason: reason })
}

/** Closes a job that happened but nobody closed. The fee is charged as on any completion. */
export async function adminCompleteBooking(bookingId: string, note = "") {
  return call("admin_complete_booking", { p_booking: bookingId, p_note: note })
}

/** Closes an open order; the customer reads the reason. */
export async function adminCloseJob(jobId: string, reason: string) {
  return call("admin_close_job", { p_job: jobId, p_reason: reason })
}

/** Tells whoever can take an open order right now. Returns how many. */
export async function adminRenotifyJob(jobId: string): Promise<ActionResult<number>> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("admin_renotify_job" as never, { p_job: jobId } as never)
  if (error) return { ok: false, error: error.message }
  revalidatePath("/admin")
  return { ok: true, data: Number(data ?? 0) }
}

export async function resolveReport(reportId: string, status: string, resolution = "") {
  return call("resolve_report", { p_report: reportId, p_status: status, p_resolution: resolution })
}

/** Asks the reporter for more; they answer with a note and files on /bao-cao. */
export async function askReportInfo(reportId: string, question: string) {
  return call("ask_report_info", { p_report: reportId, p_question: question })
}

/**
 * Staff credit a freelancer's wallet after seeing the transfer on the bank
 * statement. `ref` is the bank's transaction reference, so the same transfer
 * is not recorded twice.
 */
export async function recordTopup(proId: string, amount: number, ref: string): Promise<ActionResult> {
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: "Nhập số tiền." }
  const supabase = await supabaseServer()
  const reference = ref.trim()
  // False: that reference was already recorded, so nothing was credited.
  const { data, error } = await supabase.rpc("record_topup", { p_pro: proId, p_amount: amount, p_ref: reference })
  if (error) return { ok: false, error: messageFor(error) }
  if (data === false) return { ok: false, error: "Mã giao dịch này đã được ghi nhận rồi, không cộng lần nữa." }
  revalidatePath("/admin")
  return { ok: true, data: undefined }
}

// The AI reviewer's log ------------------------------------------------------------

export type AiSubject = "pro_profile" | "work" | "follow_up"

export interface AiDecisionItem {
  id: string
  createdAt: string
  subject: AiSubject
  /** What the AI (or the rules) decided. */
  decision: string
  reasons: string[]
  summary: string
  model: string
  proSlug: string
  proName: string
  workTitle: string | null
  /** The post's photos, or the photos the reviewer looked at. */
  photos: string[]
  overriddenAt: string | null
  overrideDecision: string | null
  overrideNote: string | null
  overriddenBy: string | null
  /** A profile suggestion (20261019100000): nothing was applied until the staff decided. */
  suggestion: boolean
}

/** Newest first, and how many decisions the last 24 hours had. Empty before the 20260929100000 migration. */
export async function aiDecisions(limit = 200): Promise<{ items: AiDecisionItem[]; last24h: number }> {
  const supabase = await supabaseServer()
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [{ data, error }, { count }] = await Promise.all([
    supabase
      .from("ai_decisions")
      .select(`
        id, created_at, subject, decision, reasons, summary, model, input,
        overridden_at, override_decision, override_note,
        pro:pros!ai_decisions_pro_id_fkey (slug, display_name),
        work:works!ai_decisions_work_id_fkey (title, image_paths),
        overrider:accounts!ai_decisions_overridden_by_fkey (full_name)
      `)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase.from("ai_decisions").select("id", { count: "exact", head: true }).gte("created_at", since),
  ])
  if (error) {
    console.error("aiDecisions failed:", error.message)
    return { items: [], last24h: 0 }
  }
  const items = (data ?? []).map((r) => {
    const pro = row(r.pro)
    const work = r.work ? row(r.work) : null
    const input = row(r.input)
    const photos = work ? work.image_paths : input.photos
    return {
      id: r.id,
      createdAt: r.created_at,
      subject: r.subject as AiSubject,
      decision: r.decision,
      reasons: r.reasons ?? [],
      summary: r.summary ?? "",
      model: r.model,
      proSlug: String(pro.slug ?? ""),
      proName: String(pro.display_name ?? "Đối tác"),
      workTitle: work ? String(work.title ?? "") : typeof input.title === "string" ? input.title : null,
      photos: Array.isArray(photos) ? photos.filter((p): p is string => typeof p === "string") : [],
      overriddenAt: r.overridden_at,
      overrideDecision: r.override_decision,
      overrideNote: r.override_note,
      overriddenBy: r.overrider ? String(row(r.overrider).full_name ?? "") || null : null,
      suggestion: input.suggestion === true,
    }
  })
  return { items, last24h: count ?? 0 }
}

/** Reverses a decision in the log; admin_override_ai_decision checks is_admin() and tells the partner. */
export async function overrideAiDecision(decisionId: string, decision: string, note = "") {
  return call("admin_override_ai_decision", { p_decision_id: decisionId, p_decision: decision, p_note: note })
}

// One partner, everything the staff need to handle the profile (20261019200000) ----------

export interface AdminProDetail {
  id: string
  slug: string
  name: string
  title: string
  bio: string
  highlights: string[]
  categories: string[]
  area: string
  homeService: boolean
  studioAddress: string | null
  /** A spa (20261108100000) and its beds. */
  spaBeds: number | null
  yearsExp: number | null
  avatar: string | null
  phone: string | null
  identity: string
  published: boolean
  acceptingJobs: boolean
  suspended: boolean
  reviewStatus: AdminPro["reviewStatus"]
  reviewNote: string | null
  requestedAt: string | null
  reviewedAt: string | null
  termsAcceptedAt: string | null
  createdAt: string
  rating: number
  ratingCount: number
  completedJobs: number
  payCode: string | null
  services: { name: string; price: number }[]
  hours: string
  works: { id: string; title: string; photo: string | null; video: boolean; hiddenReason: string | null; createdAt: string }[]
  wallet: number
  ledger: { amount: number; kind: string; note: string; createdAt: string }[]
  bookings: { id: string; status: string; date: string; customer: string; service: string; total: number }[]
  /** The AI's decisions and suggestions on this partner, and the staff's actions, newest first. */
  history: { at: string; who: string; text: string }[]
}

const REVIEW_WORD: Record<string, string> = {
  approved: "Duyệt",
  changes_requested: "Cần sửa",
  rejected: "Từ chối",
  hidden: "Ẩn bài",
  kept: "Giữ bài",
  nudged: "Nhắc nhở",
  skipped: "Chưa trả lời",
}

/** Read under the admin policies; null for anyone else or a profile that is gone. */
export async function adminProDetail(proId: string): Promise<ActionResult<AdminProDetail>> {
  if (!(await isAdmin())) return { ok: false, error: "Không có quyền." }
  const supabase = await supabaseServer()
  const [proRes, accountRes, listings, prices, hours, works, ledger, bookings, ai, actions] = await Promise.all([
    supabase.from("pros").select("*").eq("id", proId).maybeSingle(),
    supabase.from("accounts").select("phone").eq("id", proId).maybeSingle(),
    supabase.from("pro_services").select("template_id").eq("pro_id", proId).eq("active", true),
    supabase.from("pro_service_prices").select("template_id, variant_id, price").eq("pro_id", proId),
    supabase.from("working_hours").select("weekday, start_min, end_min").eq("pro_id", proId),
    supabase
      .from("works")
      .select("id, title, image_paths, video_path, hidden_at, hidden_reason, created_at")
      .eq("pro_id", proId)
      .order("created_at", { ascending: false })
      .limit(24),
    supabase.from("wallet_entries").select("amount, kind, note, created_at").eq("pro_id", proId).order("created_at", { ascending: false }),
    adminBookings("all", "", "", "", 0, proId),
    supabase
      .from("ai_decisions")
      .select("created_at, subject, decision, summary, override_decision, overridden_at, model")
      .eq("pro_id", proId)
      .neq("subject", "follow_up")
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("admin_actions" as never)
      .select("created_at, action, detail, actor:accounts!admin_actions_actor_id_fkey (full_name)")
      .eq("target_id", proId)
      .order("created_at", { ascending: false })
      .limit(15),
  ])
  const p = proRes.data as Record<string, any> | null
  if (proRes.error) return { ok: false, error: proRes.error.message }
  if (!p) return { ok: false, error: "Không tìm thấy hồ sơ." }
  const active = new Set((listings.data ?? []).map((l) => l.template_id))
  const entries = (ledger.data ?? []) as { amount: number; kind: string; note: string | null; created_at: string }[]
  const history = [
    ...(ai.data ?? []).map((d) => ({
      at: d.created_at,
      who: d.model === "rules" ? "Quy tắc" : "AI",
      text: `${d.subject === "work" ? "Bài đăng" : "Hồ sơ"}: ${REVIEW_WORD[d.decision] ?? d.decision}${d.summary ? `, ${d.summary}` : ""}`,
    })),
    ...((actions.data ?? []) as Record<string, any>[]).map((a) => {
      const detail = (a.detail ?? {}) as Record<string, any>
      const text =
        a.action === "profile_review"
          ? `${REVIEW_WORD[detail.decision] ?? detail.decision}${detail.note ? `: ${detail.note}` : ""}`
          : a.action === "pro_accepting_jobs"
            ? detail.on
              ? "Bật nhận lịch mới"
              : "Tắt nhận lịch mới"
            : a.action
      return { at: a.created_at as string, who: String(row(a.actor).full_name ?? "Nhân viên"), text }
    }),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return {
    ok: true,
    data: {
      id: p.id,
      slug: p.slug,
      name: p.display_name,
      title: p.title ?? "",
      bio: p.bio ?? "",
      highlights: p.highlights ?? [],
      categories: (p.categories ?? []).map((c: string) => categoryLabel(c as CategoryId)),
      area: [p.district, p.city].filter(Boolean).join(", "),
      homeService: Boolean(p.home_service),
      studioAddress: p.studio_address ?? null,
      spaBeds: p.kind === "spa" ? Number(p.beds ?? 1) : null,
      yearsExp: p.years_exp ?? null,
      avatar: p.avatar_path ?? null,
      phone: accountRes.data?.phone ?? null,
      identity: p.identity_status,
      published: p.published,
      acceptingJobs: p.accepting_jobs,
      suspended: Boolean(p.suspended_at),
      reviewStatus: p.review_status ?? "draft",
      reviewNote: p.review_note ?? null,
      requestedAt: p.review_requested_at ?? null,
      reviewedAt: p.reviewed_at ?? null,
      termsAcceptedAt: p.terms_accepted_at ?? null,
      createdAt: p.created_at,
      rating: Number(p.rating_avg ?? 0),
      ratingCount: p.rating_count ?? 0,
      completedJobs: p.completed_jobs ?? 0,
      payCode: p.pay_code ?? null,
      services: (prices.data ?? [])
        .filter((x) => active.has(x.template_id))
        .map((x) => ({ name: serviceName(x.template_id, x.variant_id), price: x.price })),
      hours: hoursSummary(hours.data ?? []),
      works: (works.data ?? []).map((w) => ({
        id: w.id,
        title: w.title,
        photo: (w.image_paths ?? [])[0] ?? null,
        video: Boolean(w.video_path),
        hiddenReason: w.hidden_at ? (w.hidden_reason ?? "Đã ẩn") : null,
        createdAt: w.created_at,
      })),
      wallet: entries.reduce((n, e) => n + e.amount, 0),
      ledger: entries.slice(0, 8).map((e) => ({ amount: e.amount, kind: e.kind, note: e.note ?? "", createdAt: e.created_at })),
      bookings: bookings.slice(0,10).map(b => ({
        id: b.id, status: b.status, date: b.date, customer: b.customerName, service: b.serviceLabel, total: b.total,
      })),
      history,
    },
  }
}

/** The staff's "nhận lịch mới" switch for a partner. */
export async function setAcceptingJobs(proId: string, on: boolean) {
  return call("admin_set_accepting_jobs", { p_pro: proId, p_on: on })
}

// Profiles waiting for a person (20261019100000) --------------------------------------

export interface ProfileQueueItem {
  id: string
  slug: string
  name: string
  title: string
  bio: string
  highlights: string[]
  categories: string[]
  area: string
  requestedAt: string | null
  createdAt: string
  /** What an earlier decision asked the partner to fix, when this is a second try. */
  previousNote: string | null
  services: { name: string; price: number }[]
  hours: string
  avatar: string | null
  /** Visible posts' photos, newest first. */
  photos: string[]
  /** The AI's suggestion for this request; null until it has answered. */
  ai: { decision: string; reasons: string[]; summary: string; model: string; createdAt: string } | null
}

/** Oldest request first. Read under the admin policies; empty for anyone else. */
export async function profileQueue(): Promise<ProfileQueueItem[]> {
  if (!backendEnabled) return []
  const supabase = await supabaseServer()
  const { data: pros, error } = await supabase
    .from("pros")
    .select("id, slug, display_name, avatar_path, title, bio, highlights, categories, city, district, created_at, review_requested_at, review_note")
    .eq("review_status", "pending")
    .is("suspended_at", null)
    .order("review_requested_at", { ascending: true, nullsFirst: true })
  if (error) {
    console.error("profileQueue failed:", error.message)
    return []
  }
  if (!pros?.length) return []
  const ids = pros.map((p) => p.id)
  const [prices, listings, hours, works, ai] = await Promise.all([
    supabase.from("pro_service_prices").select("pro_id, template_id, variant_id, price").in("pro_id", ids),
    supabase.from("pro_services").select("pro_id, template_id").in("pro_id", ids).eq("active", true),
    supabase.from("working_hours").select("pro_id, weekday, start_min, end_min").in("pro_id", ids),
    supabase
      .from("works")
      .select("pro_id, image_paths")
      .in("pro_id", ids)
      .is("hidden_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("ai_decisions")
      .select("pro_id, decision, reasons, summary, model, created_at")
      .in("pro_id", ids)
      .eq("subject", "pro_profile")
      .order("created_at", { ascending: false }),
  ])
  for (const r of [prices, listings, hours, works, ai]) if (r.error) console.error("profileQueue failed:", r.error.message)
  const active = new Set((listings.data ?? []).map((l) => `${l.pro_id}/${l.template_id}`))
  return pros.map((p) => {
    const since = p.review_requested_at ?? ""
    // The newest answer for this request; a 'skipped' row only says the AI could not answer yet.
    const latest = (ai.data ?? []).find((d) => d.pro_id === p.id && d.decision !== "skipped" && d.created_at >= since)
    return {
      id: p.id,
      slug: p.slug,
      name: p.display_name,
      title: p.title ?? "",
      bio: p.bio ?? "",
      highlights: p.highlights ?? [],
      categories: (p.categories ?? []).map((c: string) => categoryLabel(c as CategoryId)),
      area: [p.district, p.city].filter(Boolean).join(", "),
      requestedAt: p.review_requested_at,
      createdAt: p.created_at,
      previousNote: p.review_note,
      services: (prices.data ?? [])
        .filter((x) => x.pro_id === p.id && active.has(`${x.pro_id}/${x.template_id}`))
        .map((x) => ({ name: serviceName(x.template_id, x.variant_id), price: x.price })),
      hours: hoursSummary((hours.data ?? []).filter((h) => h.pro_id === p.id)),
      avatar: p.avatar_path || null,
      photos: (works.data ?? []).filter((w) => w.pro_id === p.id).flatMap((w) => (w.image_paths ?? []).slice(0, 1)).slice(0, 8),
      ai: latest
        ? { decision: latest.decision, reasons: latest.reasons ?? [], summary: latest.summary ?? "", model: latest.model, createdAt: latest.created_at }
        : null,
    }
  })
}

/**
 * The staff's decision on a profile, from any state (20261019200000): approving puts it live and
 * taking jobs at once. admin_decide_profile checks is_admin(), logs it and tells the partner.
 */
export async function decideProfile(proId: string, decision: "approved" | "changes_requested" | "rejected", note = "") {
  return call("admin_decide_profile", { p_pro: proId, p_decision: decision, p_note: note })
}

// The desk's customers, money and settings (20261004100000) --------------------------

export interface AdminCustomer {
  id: string
  name: string
  phone: string
  email: string | null
  createdAt: string
  isPro: boolean
  bookings: number
  completed: number
  cancelled: number
  noShows: number
  spent: number
  lastBookingAt: string | null
  suspendedAt: string | null
  suspendReason: string
}

export async function adminCustomers(query = ""): Promise<ActionResult<AdminCustomer[]>> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("admin_customers" as never, { p_query: query.trim(), p_limit: 200 } as never)
  if (error) return { ok: false, error: messageFor(error) }
  return {
    ok: true,
    data: ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      name: String(r.full_name || "—"),
      phone: String(r.phone ?? ""),
      email: (r.email as string | null) ?? null,
      createdAt: String(r.created_at),
      isPro: Boolean(r.is_pro),
      bookings: Number(r.bookings ?? 0),
      completed: Number(r.completed ?? 0),
      cancelled: Number(r.cancelled ?? 0),
      noShows: Number(r.no_shows ?? 0),
      spent: Number(r.spent ?? 0),
      lastBookingAt: (r.last_booking_at as string | null) ?? null,
      suspendedAt: (r.suspended_at as string | null) ?? null,
      suspendReason: String(r.suspend_reason ?? ""),
    })),
  }
}

export async function setAccountSuspended(accountId: string, suspended: boolean, reason = "") {
  return call("admin_set_account_suspended", { p_account: accountId, p_suspended: suspended, p_reason: reason })
}

// Support: a new password for a phone account (owner, 07/10/2026) ---------------------

// No 0/O, 1/l/I: read out over Zalo without mistakes.
const TEMP_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"

/** Ten characters with at least one letter and one digit (the password rules refuse digits only). */
function temporaryPassword(): string {
  for (;;) {
    const p = Array.from({ length: 10 }, () => TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)]).join("")
    if (/[a-zA-Z]/.test(p) && /\d/.test(p)) return p
  }
}

/**
 * Support sets a new password for someone who messaged the support Zalo from
 * the account's own phone number. Returns the password once, for the staff to
 * send back; it is never stored or logged. The account owner is notified, and
 * the admin log records who did it.
 */
export async function adminResetPassword(accountId: string): Promise<ActionResult<string>> {
  if (!backendEnabled) return { ok: false, error: "Chưa nối máy chủ." }
  const supabase = await supabaseServer()
  const { data: me } = await supabase.auth.getUser()
  if (!me.user || !(await isAdmin())) return { ok: false, error: "Không có quyền." }
  if (accountId === me.user.id) return { ok: false, error: "Đổi mật khẩu của chính bạn trong Cài đặt tài khoản." }
  const password = temporaryPassword()
  const admin = supabaseAdmin()
  const { error } = await admin.auth.admin.updateUserById(accountId, { password })
  if (error) {
    console.error("adminResetPassword failed:", error.code, error.message)
    return { ok: false, error: "Chưa đặt lại được mật khẩu, thử lại nhé." }
  }
  await Promise.all([
    admin.from("admin_actions").insert({ actor_id: me.user.id, action: "account:reset_password", target_id: accountId, detail: {} }),
    admin.from("notifications").insert({
      account_id: accountId,
      kind: "password_reset",
      title: "Mật khẩu của bạn vừa được đặt lại",
      body: "Hỗ trợ 360đẹp đã cấp mật khẩu mới theo yêu cầu qua Zalo. Đăng nhập rồi đổi mật khẩu trong Cài đặt tài khoản. Nếu bạn không yêu cầu, nhắn ngay cho hỗ trợ.",
      link: "/me/cai-dat",
    }),
  ])
  return { ok: true, data: password }
}

export interface FinanceSummary {
  completed: number
  opening: number
  closing: number
  qrIn: number
  refunds: number
  artistPaid: number
  gmv: number
  serviceRevenue: number
  commission: number
  mcnCommission: number
  mcnPaid: number
  discounts: number
  created: number
  cancelled: number
  noShows: number
  expired: number
  topupsSepay: number
  topupsStaff: number
  feesCharged: number
  adjustments: number
  voucherCredits: number
  referralPaid: number
  noShowComp: number
  owing: number
  owed: number
  credit: number
}

export interface FinanceByPro {
  proId: string
  slug: string
  name: string
  nameOnCard: string | null
  identity: string
  phone: string
  city: string
  district: string
  completed: number
  gmv: number
  commission: number
  topups: number
  balance: number
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function financeReport(from: string, to: string): Promise<ActionResult<{ summary: FinanceSummary; byPro: FinanceByPro[] }>> {
  if (!DATE.test(from) || !DATE.test(to) || from > to) return { ok: false, error: "Chọn khoảng ngày hợp lệ." }
  const supabase = await supabaseServer()
  const [summary, byPro] = await Promise.all([
    supabase.rpc("admin_finance_summary" as never, { p_from: from, p_to: to } as never),
    supabase.rpc("admin_finance_by_pro" as never, { p_from: from, p_to: to } as never),
  ])
  if (summary.error) return { ok: false, error: messageFor(summary.error) }
  if (byPro.error) return { ok: false, error: messageFor(byPro.error) }
  const s = (summary.data ?? {}) as Record<string, unknown>
  const num = (k: string) => Number(s[k] ?? 0)
  return {
    ok: true,
    data: {
      summary: {
        opening: num("opening"),
        closing: num("closing"),
        qrIn: num("qrIn"),
        refunds: num("refunds"),
        artistPaid: num("artistPaid"),
        completed: num("completed"),
        gmv: num("gmv"),
        serviceRevenue: num("serviceRevenue"),
        commission: num("commission"),
        mcnCommission: num("mcnCommission"),
        mcnPaid: num("mcnPaid"),
        discounts: num("discounts"),
        created: num("created"),
        cancelled: num("cancelled"),
        noShows: num("noShows"),
        expired: num("expired"),
        topupsSepay: num("topupsSepay"),
        topupsStaff: num("topupsStaff"),
        feesCharged: num("feesCharged"),
        adjustments: num("adjustments"),
        voucherCredits: num("voucherCredits"),
        referralPaid: num("referralPaid"),
        noShowComp: num("noShowComp"),
        owing: num("owing"),
        owed: num("owed"),
        credit: num("credit"),
      },
      byPro: ((byPro.data ?? []) as Record<string, unknown>[]).map((r) => ({
        proId: String(r.pro_id),
        slug: String(r.slug),
        name: String(r.display_name ?? ""),
        nameOnCard: (r.name_on_card as string | null) ?? null,
        identity: String(r.identity ?? "none"),
        phone: String(r.phone ?? ""),
        city: String(r.city ?? ""),
        district: String(r.district ?? ""),
        completed: Number(r.completed ?? 0),
        gmv: Number(r.gmv ?? 0),
        commission: Number(r.commission ?? 0),
        topups: Number(r.topups ?? 0),
        balance: Number(r.balance ?? 0),
      })),
    },
  }
}

/** A correction to a freelancer's wallet: signed amount, reason required, logged. */
export async function adjustWallet(proId: string, amount: number, note: string) {
  if (!Number.isInteger(amount) || amount === 0) return { ok: false as const, error: "Nhập số tiền (âm để trừ)." }
  return call("admin_adjust_wallet", { p_pro: proId, p_amount: amount, p_note: note })
}

export interface PlatformSettings {
  studioBookingOpen: boolean
  companyName: string
  companyTaxId: string
  companyAddress: string
  supportZalo: string
  supportEmail: string
  topupBankBin: string
  topupAccountNo: string
  topupAccountName: string
  referralEnabled: boolean
  referralCustomerAmount: number
  referralProAmount: number
  referralMinTotal: number
  referralMonthlyCap: number
  voucherDays: number
}

export interface FeePolicyView {
  commissionRate: number
  walletFloor: number
  confirmWithinHours: number
  freeCancelHours: number
  lateCancelRate: number
  nearTravelKm: number
  nearTravelFee: number
  travelFeeCap: number
  urgentWithinHours: number
  urgentFee: number
}

export interface AdminAction {
  id: string
  createdAt: string
  actor: string
  action: string
  targetId: string | null
  detail: Record<string, unknown>
}

export async function adminSettings(): Promise<{ settings: PlatformSettings; fees: FeePolicyView; log: AdminAction[] }> {
  const supabase = await supabaseServer()
  const [{ data: s }, { data: f }, { data: log }] = await Promise.all([
    supabase.from("platform_settings").select("*").maybeSingle(),
    supabase.from("fee_policy").select("*").maybeSingle(),
    supabase
      .from("admin_actions" as never)
      .select("id, created_at, action, target_id, detail, actor:accounts!admin_actions_actor_id_fkey (full_name)")
      .order("created_at", { ascending: false })
      .limit(100),
  ])
  const r = (s ?? {}) as Record<string, unknown>
  const p = (f ?? {}) as Record<string, unknown>
  const text = (v: unknown) => (v == null ? "" : String(v))
  return {
    settings: {
      studioBookingOpen: r.studio_booking_open === true,
      companyName: text(r.company_name),
      companyTaxId: text(r.company_tax_id),
      companyAddress: text(r.company_address),
      supportZalo: text(r.support_zalo),
      supportEmail: text(r.support_email),
      topupBankBin: text(r.topup_bank_bin),
      topupAccountNo: text(r.topup_account_no),
      topupAccountName: text(r.topup_account_name),
      referralEnabled: Boolean(r.referral_enabled),
      referralCustomerAmount: Number(r.referral_customer_amount ?? 0),
      referralProAmount: Number(r.referral_pro_amount ?? 0),
      referralMinTotal: Number(r.referral_min_total ?? 0),
      referralMonthlyCap: Number(r.referral_monthly_cap ?? 0),
      voucherDays: Number(r.voucher_days ?? 0),
    },
    fees: {
      commissionRate: Number(p.commission_rate ?? 0),
      walletFloor: Number(p.wallet_floor ?? 0),
      confirmWithinHours: Number(p.confirm_within_hours ?? 0),
      freeCancelHours: Number(p.free_cancel_hours ?? 0),
      lateCancelRate: Number(p.late_cancel_rate ?? 0),
      nearTravelKm: Number(p.near_travel_km ?? 0),
      nearTravelFee: Number(p.near_travel_fee ?? 0),
      travelFeeCap: Number(p.travel_fee_cap ?? 0),
      urgentWithinHours: Number(p.urgent_within_hours ?? 0),
      urgentFee: Number(p.urgent_fee ?? 0),
    },
    log: ((log ?? []) as Record<string, unknown>[]).map((a) => ({
      id: String(a.id),
      createdAt: String(a.created_at),
      actor: String(row(a.actor).full_name ?? "Hệ thống"),
      action: String(a.action),
      targetId: (a.target_id as string | null) ?? null,
      detail: (a.detail ?? {}) as Record<string, unknown>,
    })),
  }
}

/** platform_settings is admin-writable under row level security; the change is logged by a trigger. */
export async function updatePlatformSettings(s: PlatformSettings): Promise<ActionResult> {
  const blank = (v: string) => (v.trim() === "" ? null : v.trim())
  const supabase = await supabaseServer()
  const { data, error } = await supabase
    .from("platform_settings")
    .update({
      studio_booking_open: s.studioBookingOpen,
      company_name: blank(s.companyName),
      company_tax_id: blank(s.companyTaxId),
      company_address: blank(s.companyAddress),
      support_zalo: blank(s.supportZalo),
      support_email: blank(s.supportEmail),
      topup_bank_bin: blank(s.topupBankBin),
      topup_account_no: blank(s.topupAccountNo),
      topup_account_name: blank(s.topupAccountName),
      referral_enabled: s.referralEnabled,
      referral_customer_amount: s.referralCustomerAmount,
      referral_pro_amount: s.referralProAmount,
      referral_min_total: s.referralMinTotal,
      referral_monthly_cap: s.referralMonthlyCap,
      voucher_days: s.voucherDays,
    } as never)
    .eq("id", true)
    .select("id")
  if (error) return { ok: false, error: messageFor(error) }
  if (!data?.length) return { ok: false, error: "Không lưu được: tài khoản này không có quyền quản trị." }
  revalidatePath("/admin")
  revalidatePath("/", "layout")
  return { ok: true, data: undefined }
}

// The help assistant's questions (20261007100000) ---------------------------------

export interface AdminHelpQuestion {
  id: string
  createdAt: string
  audience: "khach" | "doi-tac"
  question: string
  answer: string
  sources: string[]
  covered: boolean
  handoff: boolean
  helpful: boolean | null
  model: string
}

export type HelpQuestionFilter = "all" | "uncovered" | "unhelpful"

/** Newest first. "uncovered": the help centre had no answer; "unhelpful": a thumbs down. */
export async function adminHelpQuestions(filter: HelpQuestionFilter = "all"): Promise<ActionResult<AdminHelpQuestion[]>> {
  if (!backendEnabled) return { ok: true, data: [] }
  const supabase = await supabaseServer()
  let query = supabase
    .from("help_questions")
    .select("id, created_at, audience, question, answer, sources, covered, handoff, helpful, model")
    .order("created_at", { ascending: false })
    .limit(200)
  if (filter === "uncovered") query = query.eq("covered", false)
  if (filter === "unhelpful") query = query.eq("helpful", false)
  const { data, error } = await query
  if (error) return { ok: false, error: messageFor(error) }
  return {
    ok: true,
    data: (data ?? []).map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      audience: r.audience === "doi-tac" ? "doi-tac" : "khach",
      question: r.question,
      answer: r.answer,
      sources: r.sources ?? [],
      covered: r.covered,
      handoff: r.handoff,
      helpful: r.helpful,
      model: r.model,
    })),
  }
}

// The chat behind a report --------------------------------------------------------------

export interface ReportChatMessage {
  id: string
  sentAt: string
  sender: "customer" | "pro"
  body: string
  photos: string[]
}

/**
 * The conversation between the two people a report is about, for the staff
 * deciding it. admin_report_chat checks is_admin() and logs the look; chat
 * photos are private, so the server signs them for 15 minutes.
 */
export async function reportChat(reportId: string): Promise<ActionResult<ReportChatMessage[]>> {
  if (!backendEnabled) return { ok: true, data: [] }
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("admin_report_chat", { p_report: reportId })
  if (error) return { ok: false, error: messageFor(error) }
  const rows = data ?? []
  const paths = rows.flatMap((r) => r.image_paths ?? [])
  const signed = paths.length ? await supabaseAdmin().storage.from("chat").createSignedUrls(paths, 15 * 60) : null
  const url = new Map((signed?.data ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])))
  revalidatePath("/admin")
  return {
    ok: true,
    data: rows.map((r) => ({
      id: r.message_id,
      sentAt: r.sent_at,
      sender: r.sender === "pro" ? "pro" : "customer",
      body: r.body,
      photos: (r.image_paths ?? []).flatMap((p) => (url.has(p) ? [url.get(p)!] : [])),
    })),
  }
}

// The catalogue -----------------------------------------------------------------------

/** How many partners picked each price: "template/variant/price" → count. Listings are public. */
export async function catalogUsage(): Promise<ActionResult<Record<string, number>>> {
  if (!backendEnabled) return { ok: true, data: {} }
  const supabase = await supabaseServer()
  const { data, error } = await supabase.from("pro_service_prices").select("template_id, variant_id, price").limit(10000)
  if (error) return { ok: false, error: messageFor(error) }
  const counts: Record<string, number> = {}
  for (const r of data ?? []) {
    const key = `${r.template_id}/${r.variant_id}/${r.price}`
    counts[key] = (counts[key] ?? 0) + 1
  }
  return { ok: true, data: counts }
}

// The overview: what needs a person now, and how the week went --------------------------

export interface AdminOverview {
  bookingsToday: number
  pendingConfirm: number
  /** Still pending after confirm_by: the expiry job is late, or the partner is about to lose it. */
  overdueConfirm: number
  created7d: number
  completed7d: number
  cancelled7d: number
  newAccounts7d: number
  newPros7d: number
  unpublishedPros: number
  lowReviews7d: number
  openJobs: number
  openCastings: number
  uncoveredHelp7d: number
}

const EMPTY_OVERVIEW: AdminOverview = {
  bookingsToday: 0,
  pendingConfirm: 0,
  overdueConfirm: 0,
  created7d: 0,
  completed7d: 0,
  cancelled7d: 0,
  newAccounts7d: 0,
  newPros7d: 0,
  unpublishedPros: 0,
  lowReviews7d: 0,
  openJobs: 0,
  openCastings: 0,
  uncoveredHelp7d: 0,
}

/**
 * Head counts only, so the desk opens fast. Requests and castings are read
 * with the service role (their policies show them to the people involved, not
 * to staff), which is why this checks is_admin first: every export of a
 * "use server" file can be called from a browser.
 */
export async function adminOverview(): Promise<AdminOverview> {
  if (!backendEnabled || !(await isAdmin())) return EMPTY_OVERVIEW
  const supabase = await supabaseServer()
  const service = supabaseAdmin()
  const now = new Date()
  const dayStart = new Date(`${todayISO()}T00:00:00+07:00`)
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000)
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const count = async (query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count: n, error } = await query
    if (error) throw new Error(messageFor(error))
    return n ?? 0
  }
  const head = { count: "exact" as const, head: true }
  const [
    bookingsToday,
    pendingConfirm,
    overdueConfirm,
    created7d,
    completed7d,
    cancelled7d,
    newAccounts7d,
    newPros7d,
    unpublishedPros,
    lowReviews7d,
    openJobs,
    openCastings,
    uncoveredHelp7d,
  ] = await Promise.all([
    count(
      supabase
        .from("bookings")
        .select("id", head).eq("in_cart", false)
        .gte("starts_at", dayStart.toISOString())
        .lt("starts_at", dayEnd.toISOString())
        .in("status", ["pending", "confirmed", "in_progress", "completed"]),
    ),
    count(supabase.from("bookings").select("id", head).eq("in_cart", false).eq("status", "pending")),
    count(supabase.from("bookings").select("id", head).eq("in_cart", false).eq("status", "pending").lt("confirm_by", now.toISOString())),
    count(supabase.from("bookings").select("id", head).eq("in_cart", false).gte("created_at", weekAgo)),
    count(supabase.from("bookings").select("id", head).eq("in_cart", false).eq("status", "completed").gte("completed_at", weekAgo)),
    count(supabase.from("bookings").select("id", head).eq("in_cart", false).eq("status", "cancelled").gte("cancelled_at", weekAgo)),
    count(supabase.from("accounts").select("id", head).gte("created_at", weekAgo)),
    count(supabase.from("pros").select("id", head).gte("created_at", weekAgo)),
    count(supabase.from("pros").select("id", head).eq("published", false).is("suspended_at", null)),
    count(supabase.from("reviews").select("booking_id", head).lte("rating", 2).is("hidden_at", null).gte("created_at", weekAgo)),
    count(service.from("jobs").select("id", head).eq("status", "open")),
    count(service.from("castings").select("id", head).eq("status", "open")),
    count(supabase.from("help_questions").select("id", head).eq("covered", false).gte("created_at", weekAgo)),
  ])
  return {
    bookingsToday,
    pendingConfirm,
    overdueConfirm,
    created7d,
    completed7d,
    cancelled7d,
    newAccounts7d,
    newPros7d,
    unpublishedPros,
    lowReviews7d,
    openJobs,
    openCastings,
    uncoveredHelp7d,
  }
}

// Reviews: hide one that breaks the rules (set_review_hidden) --------------------------

export interface AdminReview {
  bookingId: string
  createdAt: string
  rating: number
  body: string
  tags: string[]
  author: string
  proName: string
  proSlug: string
  serviceLabel: string
  hidden: boolean
  reply: string | null
  photos: number
}

/** Newest first; admins read hidden ones too (row level security). */
export async function adminReviews(): Promise<ActionResult<AdminReview[]>> {
  if (!backendEnabled) return { ok: true, data: [] }
  const supabase = await supabaseServer()
  const { data, error } = await supabase
    .from("reviews")
    .select(
      "booking_id, created_at, rating, body, tags, author_name, hidden_at, reply, service_label, photo_paths, pro:pros!reviews_pro_id_fkey (slug, display_name)",
    )
    .order("created_at", { ascending: false })
    .limit(200)
  if (error) return { ok: false, error: messageFor(error) }
  return {
    ok: true,
    data: (data ?? []).map((r) => ({
      bookingId: r.booking_id,
      createdAt: r.created_at,
      rating: r.rating,
      body: r.body ?? "",
      tags: r.tags ?? [],
      author: r.author_name || "Khách",
      proName: String(row(r.pro).display_name ?? "Đối tác"),
      proSlug: String(row(r.pro).slug ?? ""),
      serviceLabel: r.service_label ?? "",
      hidden: Boolean(r.hidden_at),
      reply: r.reply,
      photos: (r.photo_paths ?? []).length,
    })),
  }
}

// Requests and castings, read-only ---------------------------------------------------------

export interface AdminJob {
  id: string
  createdAt: string
  startsAt: string
  status: string
  service: string
  description: string
  place: string
  atHome: boolean
  customer: string
  /** Null on a very old order; otherwise how many partners were told. */
  notified: number | null
  customerPhone: string | null
  price: number | null
  quantity: number
  bookingId: string | null
}

export interface AdminCasting {
  id: string
  createdAt: string
  startsAt: string
  status: string
  title: string
  compensation: string
  place: string
  proName: string
  proSlug: string
  slots: number
  accepted: number
  applications: number
  pending: number
}

/**
 * What customers asked for on the request board and what partners posted as
 * castings, so staff can see demand nobody answered. Their policies show them
 * to the people involved only, so the server reads them with the service role
 * after checking is_admin.
 */
export async function adminRequests(): Promise<ActionResult<{ jobs: AdminJob[]; castings: AdminCasting[] }>> {
  if (!backendEnabled) return { ok: true, data: { jobs: [], castings: [] } }
  if (!(await isAdmin())) return { ok: false, error: "Không có quyền." }
  const service = supabaseAdmin()
  const [jobsRes, castingsRes] = await Promise.all([
    service
      .from("jobs")
      .select("id, created_at, starts_at, status, template_id, variant_id, description, city, district, at_home, booking_id, notified, price, quantity, customer:accounts!jobs_customer_id_fkey (full_name, phone)")
      .order("created_at", { ascending: false })
      .limit(150),
    service
      .from("castings")
      .select("id, created_at, starts_at, status, title, compensation, city, district, slots, accepted_count, pro:pros!castings_pro_id_fkey (slug, display_name)")
      .order("created_at", { ascending: false })
      .limit(100),
  ])
  if (jobsRes.error) return { ok: false, error: messageFor(jobsRes.error) }
  if (castingsRes.error) return { ok: false, error: messageFor(castingsRes.error) }
  const jobs = jobsRes.data ?? []
  const castings = castingsRes.data ?? []
  const appsRes = castings.length
    ? await service.from("casting_applications").select("casting_id, status").in("casting_id", castings.map((c) => c.id))
    : { data: [] as { casting_id: string; status: string }[] }
  const apps = new Map<string, { all: number; pending: number }>()
  for (const a of appsRes.data ?? []) {
    const n = apps.get(a.casting_id) ?? { all: 0, pending: 0 }
    n.all += 1
    if (a.status === "pending") n.pending += 1
    apps.set(a.casting_id, n)
  }
  const place = (district: string | null, city: string | null) => [district, city].filter(Boolean).join(", ")
  return {
    ok: true,
    data: {
      jobs: jobs.map((j) => ({
        id: j.id,
        createdAt: j.created_at,
        startsAt: j.starts_at,
        status: j.status,
        service: serviceName(j.template_id, j.variant_id),
        description: j.description ?? "",
        place: place(j.district, j.city),
        atHome: Boolean(j.at_home),
        customer: String(row(j.customer).full_name ?? "Khách"),
        notified: j.notified,
        customerPhone: (row(j.customer).phone as string | null | undefined) ?? null,
        price: j.price,
        quantity: j.quantity ?? 1,
        bookingId: j.booking_id,
      })),
      castings: castings.map((c) => ({
        id: c.id,
        createdAt: c.created_at,
        startsAt: c.starts_at,
        status: c.status,
        title: c.title,
        compensation: c.compensation,
        place: place(c.district, c.city),
        proName: String(row(c.pro).display_name ?? "Đối tác"),
        proSlug: String(row(c.pro).slug ?? ""),
        slots: c.slots,
        accepted: c.accepted_count,
        applications: apps.get(c.id)?.all ?? 0,
        pending: apps.get(c.id)?.pending ?? 0,
      })),
    },
  }
}

// One booking, in full -------------------------------------------------------------------

export interface AdminBookingDetail {
  lines: { id: string; name: string; quantity: number; total: number; status: string }[]
  mismatch: boolean
  refunded: number
  id: string
  status: string
  source: string
  startsAt: string
  endsAt: string
  createdAt: string
  confirmedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancelledBy: string | null
  cancelReason: string | null
  paidAt: string | null
  serviceLabel: string
  note: string
  atHome: boolean
  place: string
  addressNote: string
  servicePrice: number
  travelFee: number
  urgentFee: number
  total: number
  discount: number
  commission: number
  customer: { id: string; name: string; phone: string | null }
  pro: { id: string; slug: string; name: string; phone: string | null; suspended: boolean }
}

/** The customer's and partner's page refuses anyone else, so the desk has its own. Phones included: support calls them. */
export async function adminBookingDetail(id: string): Promise<AdminBookingDetail | null> {
  if (!(await isAdmin())) return null
  const service = supabaseAdmin()
  const { data: selected, error } = await service.from("bookings").select("*").eq("id", id).maybeSingle()
  if (error) throw new Error(messageFor(error))
  if (!selected) return null
  const b = selected.in_cart && selected.parent_booking_id
    ? (await service.from("bookings").select("*").eq("id",selected.parent_booking_id).single().throwOnError()).data
    : selected
  if (!b || b.in_cart) return null
  const children = await service.from("bookings").select("*").eq("parent_booking_id", b.id).eq("in_cart",true).order("id").throwOnError()
  const lines = [b, ...children.data]
  const sum = (key: "total" | "discount" | "service_price" | "commission" | "travel_fee" | "urgent_fee") =>
    lines.reduce((n,x) => n + (x[key] ?? 0), 0)
  const [accounts, pro] = await Promise.all([
    service.from("accounts").select("id, full_name, phone").in("id", [b.customer_id, b.pro_id]),
    service.from("pros").select("slug, display_name, suspended_at").eq("id", b.pro_id).maybeSingle(),
  ])
  const account = (who: string) => (accounts.data ?? []).find((a) => a.id === who)
  return {
    id: b.id,
    lines: lines.map(x => ({ id:x.id, name:serviceName(x.template_id,x.variant_id), quantity:x.quantity, total:x.total ?? 0, status:x.status })),
    mismatch: lines.some(x => x.status !== b.status && !(x.status === "cancelled" && ["declined","expired","no_show"].includes(b.status))),
    refunded: b.refunded_amount ?? 0,
    status: b.status,
    source: b.source,
    startsAt: b.starts_at,
    endsAt: b.ends_at,
    createdAt: b.created_at,
    confirmedAt: b.confirmed_at,
    completedAt: b.completed_at,
    cancelledAt: b.cancelled_at,
    cancelledBy: b.cancelled_by,
    cancelReason: b.cancel_reason,
    paidAt: b.paid_at,
    serviceLabel: lines.map(x => serviceName(x.template_id, x.variant_id)).join(" + "),
    note: b.note ?? "",
    atHome: Boolean(b.at_home),
    place: [b.address, b.district, b.city].filter(Boolean).join(", "),
    addressNote: b.address_note ?? "",
    servicePrice: sum("service_price"),
    travelFee: sum("travel_fee"),
    urgentFee: sum("urgent_fee"),
    total: sum("total"),
    discount: sum("discount"),
    commission: sum("commission"),
    customer: { id: b.customer_id, name: account(b.customer_id)?.full_name || "Khách", phone: account(b.customer_id)?.phone ?? null },
    pro: { id: b.pro_id, slug: pro.data?.slug ?? "", name: pro.data?.display_name || "Đối tác", phone: account(b.pro_id)?.phone ?? null, suspended: Boolean(pro.data?.suspended_at) },
  }
}

// Transfers the bank reported with no pay code -----------------------------------------

export interface UnmatchedTransfer {
  ref: string
  content: string
  amount: number
  createdAt: string
}

export async function unmatchedTransfers(): Promise<ActionResult<UnmatchedTransfer[]>> {
  const supabase = await supabaseServer()
  const { data, error } = await supabase.rpc("admin_unmatched_transfers" as never)
  if (error) return { ok: false, error: messageFor(error) }
  return { ok: true, data: (data ?? []) as unknown as UnmatchedTransfer[] }
}

export async function resolveTransfer(ref: string) {
  return call("admin_resolve_transfer", { p_ref: ref })
}
