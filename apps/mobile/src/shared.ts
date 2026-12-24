/**
 * The only door from the app into the web repo's `lib/`. Everything here is
 * pure TypeScript with no dependency but each other, so web and app rank the
 * feed, price a booking and name a category the same way.
 *
 * Not imported, on purpose: lib/utils.ts (pulls in clsx/tailwind-merge),
 * lib/supabase/*, lib/api/*, lib/auth/* (Next.js server code). The app's own
 * versions live in src/data/*.
 */
export * from "@shared/design/tokens"
export * from "@shared/design/category-icons"
export * from "@shared/design/brand"
export * from "@shared/design/photos"
export type * from "@shared/types"
export * from "@shared/catalog"
export * from "@shared/read-pages"
export { assembleServices, attachSpaHours } from "@shared/catalog-read"
export * from "@shared/partner"
export type { MarketplaceStep } from "@shared/growth"
export * from "@shared/launch"
export * from "@shared/working-hours"
export * from "@shared/feed"
export * from "@shared/occasions"
export * from "@shared/pricing"
export * from "@shared/geo"
export * from "@shared/trust"
export * from "@shared/video-meta"
export * from "@shared/offers"
export * from "@shared/trade"
export * from "@shared/connection"
export * from "@shared/booking-actions"
export * from "@shared/auth/identifier"
export * from "@shared/conduct"
export * from "@shared/chat-location"
export * from "@shared/chat-inbox"
export * from "@shared/chat-history"
export * from "@shared/chat-refresh"
export * from "@shared/discovery"
export * from "@shared/service-cart"
export * from "@shared/spa"

export * from "../../../lib/appointments"

export * from "@shared/marketplace-feed"

export * from "@shared/request-goals"
export * from "@shared/request-copy"

export * from "@shared/payments/vietqr"
export { hasMcnMembership } from "@shared/mcn-types"
export * from "@shared/payments/checkout"
