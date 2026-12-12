import { createServerClient, type SetAllCookies } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { SUPABASE_ANON_KEY, SUPABASE_URL, backendEnabled } from "@/lib/supabase/env"

/**
 * Signed-in-only areas. The server decides, not the rendered page.
 *
 * Not here: /book, which a visitor can walk through (service, place, time,
 * total) before being asked to sign in at "Gửi yêu cầu"; creating the booking
 * is still a signed-in RPC. And /me itself, whose signed-out view is the way
 * in (sign in, help, policy) -- everything under it stays private.
 */
const PRIVATE = ["/studio", "/bookings", "/requests", "/me/", "/tin-nhan", "/thong-bao", "/bao-cao", "/mcn/dashboard"]
const ADMIN = "/admin"
/**
 * The steps that connect two people, where a phone number is required (the owner, 07/10/2026):
 * booking, posting a request, the partner studio. Signing up does not need one.
 */
const NEEDS_PHONE = ["/book", "/requests/new", "/studio", "/mcn/dashboard"]

export async function middleware(request: NextRequest) {
  // Without a backend the app is the labelled browser demo: nothing to guard.
  if (!backendEnabled) return NextResponse.next()

  const path = request.nextUrl.pathname
  const isPrivate = PRIVATE.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)))
  const needsPhone = NEEDS_PHONE.some((p) => path === p || path.startsWith(`${p}/`))
  const isAdmin = path === ADMIN || path.startsWith(`${ADMIN}/`)

  // Apply refreshes (including removals and cache headers) to redirects too.
  // Supabase may deliver them in more than one setAll call.
  const changes: Parameters<SetAllCookies>[0] = []
  const cacheHeaders = new Headers()
  const finish = (redirect?: string, next?: string) => {
    let response: NextResponse
    if (redirect) {
      const url = request.nextUrl.clone()
      url.pathname = redirect
      url.search = next ? `?next=${encodeURIComponent(next)}` : ""
      response = NextResponse.redirect(url)
      response.headers.set("Cache-Control", "private, no-store")
    } else {
      // The root layout reads it to load less for the desk (app/layout.tsx).
      const headers = new Headers(request.headers)
      headers.set("x-pathname", path)
      response = NextResponse.next({ request: { headers } })
    }
    for (const { name, value, options } of changes) response.cookies.set(name, value, options)
    cacheHeaders.forEach((value, key) => response.headers.set(key, value))
    return response
  }

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        changes.push(...list)
        for (const [key, value] of Object.entries(headers)) cacheHeaders.set(key, value)
      },
    },
  })

  // Public pages only need a refresh here. Never trust the returned session:
  // the layout loads the verified user via authUser() when it reads their data.
  if (!isPrivate && !needsPhone && !isAdmin) {
    await supabase.auth.getSession()
    return finish()
  }
  const { data } = await supabase.auth.getUser()
  if (!data.user) {
    if (isPrivate) return finish("/login", path + request.nextUrl.search)
    if (isAdmin) return finish("/login", path)
    return finish() // /book is open to visitors.
  }

  // The database refuses these steps without a number too (require_phone()).
  if (needsPhone) {
    const { data: account } = await supabase.from("accounts").select("phone").eq("id", data.user.id).maybeSingle()
    if (account && !account.phone) return finish("/me/so-dien-thoai", path + request.nextUrl.search)
  }

  // The support desk enforces support/admin roles in its database RPC.
  if (isAdmin && path !== "/admin/cskh") {
    const { data: account } = await supabase
      .from("accounts")
      .select("is_admin")
      .eq("id", data.user.id)
      .maybeSingle()
    if (!account?.is_admin) return finish("/")
  }

  return finish()
}

export const config = {
  // API handlers authenticate independently and can refresh their own cookies.
  matcher: ["/((?!api/|_next/static|_next/image|images/|brand/|favicon|icon|apple-icon|manifest|robots.txt|sitemap.xml).*)"],
}
