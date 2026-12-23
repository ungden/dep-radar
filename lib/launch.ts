import type { Pro, ServiceTemplate } from "./types"

/**
 * Launch switch. While seeded demo freelancers, customers, works and reviews
 * are public, the site says so (home banner, footer, /chinh-sach). Off since
 * 03/11/2026: the seed profiles have been hidden since 05/10 (rows kept), so
 * every public profile is real. Turn it on again if they are ever re-published.
 */
export const DEMO_DATA_LIVE = false

/**
 * Identity verification (CCCD front and back + a portrait holding the card,
 * app/api/identity). Built and tested on 08/10/2026, then held back by the
 * owner the same day ("khoan cần KYC thật, sau này bật sau"): partners onboard
 * without it; model services and casting calls stay closed until it opens.
 * When on, AI decides the clear cases; the uncertain ones wait for the staff
 * (Admin › Xác minh), with their photos kept privately until decided. The hash
 * salt is IDENTITY_HASH_SALT, or derived from the service role key when unset.
 * Turning it on: set this to true; the app reads the same flag (apps/mobile
 * src/shared.ts) from its next build.
 */
export const IDENTITY_VERIFICATION_OPEN = false

/**
 * Model services and casting calls need a verified identity, so they open with
 * it. While closed, no menu, search filter, page title or share image offers
 * them (lib/catalog.ts openCategory): a customer cannot book one.
 */
export const MODEL_SERVICES_OPEN = IDENTITY_VERIFICATION_OPEN

/**
 * The support Zalo, for the help centre's written answers (lib/help/knowledge.ts).
 * Buttons read the live one from Admin › Cấu hình (platform_settings.support_zalo);
 * change both together.
 */
export const SUPPORT_ZALO = "0987220101"

/**
 * Partners verify their identity before their profile is shown (owner, 08/10/2026):
 * the profile review asks for it (lib/ai/rules.ts). False makes it optional again
 * (a badge and the model services only).
 */
export const IDENTITY_REQUIRED_FOR_PARTNERS = IDENTITY_VERIFICATION_OPEN && true

/** Studio visits are held back while the marketplace focuses on travelling freelancers. */
export const DEFAULT_STUDIO_BOOKING_OPEN = false

export const serviceLocationOpen = (template: Pick<ServiceTemplate, "studioOnly"> | undefined, studioBookingOpen = DEFAULT_STUDIO_BOOKING_OPEN) =>
  Boolean(template) && (studioBookingOpen || !template?.studioOnly)

/** A spa (owner, 08/11/2026) is a place customers go to, open whatever the studio switch says. */
export const isSpa = (pro: Pick<Pro, "kind"> | null | undefined) => pro?.kind === "spa"

export const providerLocationOpen = (pro: Pick<Pro, "homeService" | "kind">, studioBookingOpen = DEFAULT_STUDIO_BOOKING_OPEN) =>
  studioBookingOpen || pro.homeService || isSpa(pro)

/** One partner's listing of a service: a spa may list what is only done on site. */
export const listingLocationOpen = (
  template: Pick<ServiceTemplate, "studioOnly"> | undefined,
  pro: Pick<Pro, "kind"> | null | undefined,
  studioBookingOpen = DEFAULT_STUDIO_BOOKING_OPEN,
) => serviceLocationOpen(template, studioBookingOpen || isSpa(pro))
