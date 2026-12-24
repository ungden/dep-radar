import { execFileSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import { routeForLink } from "../apps/mobile/src/data/link-routes"

const id = "0b8f7c1e-1111-4222-8333-444455556666"

describe("links in notifications", () => {
  it.each(["", "https://360dep.vn", "https://www.360dep.vn"])("open the app's own screen (host %j)", (host) => {
    expect(routeForLink(`${host}/bookings/${id}`)).toEqual({ pathname: "/bookings/[id]", params: { id } })
    expect(routeForLink(`${host}/tin-nhan/${id}?from=push`)).toEqual({ pathname: "/tin-nhan/[id]", params: { id } })
    expect(routeForLink(`${host}/studio/jobs`)).toBe("/studio/viec-moi")
  })

  it("open the part of the profile the reminder is about", () => {
    expect(routeForLink("/studio/services")).toBe("/ho-so-doi-tac?step=1")
    expect(routeForLink("/studio/profile/edit#gio-lam")).toBe("/ho-so-doi-tac?step=3")
    expect(routeForLink("https://www.360dep.vn/studio/profile/edit#anh-dai-dien")).toBe("/ho-so-doi-tac?step=4")
    expect(routeForLink("/studio/profile/edit#mo-ho-so")).toBe("/ho-so-doi-tac?step=5")
    expect(routeForLink("/studio/profile/edit")).toBe("/ho-so-doi-tac?step=0")
  })

  it("leaves other sites to the browser", () => {
    expect(routeForLink(`https://example.com/bookings/${id}`)).toBeNull()
  })
})

it("never writes the brand name where the domain belongs", () => {
  // The domain is 360dep.vn; "360đẹp" is only the name people read.
  let found = ""
  try {
    found = execFileSync("git", ["grep", "-nE", "360đẹp(\\\\)?\\.vn|360đẹp\\.supabase", "--", "app", "components", "lib", "apps/mobile/src"], { encoding: "utf8" })
  } catch {
    // git grep exits 1 when nothing matches.
  }
  expect(found).toBe("")
})
