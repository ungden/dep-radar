/** An app screen. Plain data, so the root tests can read this file without expo-router. */
export type AppRoute = string | { pathname: string; params: Record<string, string> }

/**
 * Notifications (in the list and as pushes) carry web paths like
 * "/bookings/<id>". Open the native screen when there is one, the web page
 * inside the app otherwise.
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"

/** The sections of the web's profile page, as the app's own steps (partnerProgress, lib/partner.ts). */
const PROFILE_SECTION: Record<string, number> = { "noi-phuc-vu": 2, "gio-lam": 3, "anh-dai-dien": 4, "mo-ho-so": 5 }

export function routeForLink(link: string): AppRoute | null {
  // "/studio/profile/edit#gio-lam" names the part of the profile to finish.
  const section = link.split("#")[1] ?? ""
  const path = link.replace(/^https?:\/\/(www\.)?360dep\.vn/, "").split(/[?#]/)[0].replace(/\/$/, "") || "/"
  let m: RegExpMatchArray | null
  if ((m = path.match(new RegExp(`^/bookings/(${UUID})/review$`, "i")))) return { pathname: "/danh-gia/[bookingId]", params: { bookingId: m[1] } }
  if ((m = path.match(new RegExp(`^/bookings/(${UUID})$`, "i")))) return { pathname: "/bookings/[id]", params: { id: m[1] } }
  if (path === "/bookings") return "/lich-hen"
  if ((m = path.match(new RegExp(`^/tin-nhan/(${UUID})$`, "i")))) return { pathname: "/tin-nhan/[id]", params: { id: m[1] } }
  if (path === "/tin-nhan") return "/tin-nhan"
  if ((m = path.match(new RegExp(`^/requests/(${UUID})$`, "i")))) return { pathname: "/yeu-cau/[id]", params: { id: m[1] } }
  if (path === "/requests") return "/yeu-cau"
  if (path === "/requests/new") return "/yeu-cau/moi"
  if ((m = path.match(new RegExp(`^/tuyen-mau/(${UUID})$`, "i")))) return { pathname: "/tuyen-mau/[id]", params: { id: m[1] } }
  if (path === "/tuyen-mau") return "/tuyen-mau"
  if ((m = path.match(/^\/pros\/([^/]+)$/))) return { pathname: "/pros/[id]", params: { id: decodeURIComponent(m[1]) } }
  if ((m = path.match(/^\/works\/([^/]+)$/))) return { pathname: "/works/[id]", params: { id: decodeURIComponent(m[1]) } }
  if ((m = path.match(/^\/dich-vu\/([^/]+)$/))) return { pathname: "/dich-vu/[id]", params: { id: decodeURIComponent(m[1]) } }
  if (path === "/thong-bao") return "/thong-bao"
  if (path === "/bao-cao") return "/bao-cao"
  if (path === "/gioi-thieu") return "/gioi-thieu"
  if (path === "/me/dia-chi") return "/dia-chi"
  // 'job_new': the board of requests, where "Nhận việc" is.
  if (path === "/studio/jobs" || path === "/studio/requests" || path === "/studio/viec-moi") return "/studio/viec-moi"
  // 'fee_due' / 'wallet_topup': "Hôm nay" shows what is owed and how to pay it
  // (the wallet's history stays on the web, one tap from there).
  if (path === "/studio" || path === "/studio/wallet") return "/studio"
  // Notifications about the partner's profile and posts.
  if (path === "/studio/profile" || path === "/studio/profile/edit") return `/ho-so-doi-tac?step=${PROFILE_SECTION[section] ?? 0}`
  if (path === "/studio/services") return "/ho-so-doi-tac?step=1"
  if (path === "/studio/works") return "/ho-so-doi-tac?step=4"
  if (path === "/studio/schedule") return "/studio/lich"
  if (path === "/") return "/"
  return null
}
