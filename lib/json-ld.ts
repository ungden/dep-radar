import { categoryLabel } from "./catalog"
import { showsAverage } from "./connection"
import { absoluteUrl } from "./env"
import { priceBand } from "./trade"
import type { ServiceTemplate } from "./types"

/**
 * The aggregateRating of a profile, or nothing. Search engines get the same
 * rule as the page: no average until there are MIN_REVIEWS_FOR_AVERAGE real
 * reviews behind it (lib/connection.ts), and none at all over sample data.
 */
export function aggregateRatingFor(rating: { average: number; count: number }, sample = false) {
  if (sample || !showsAverage(rating.count)) return undefined
  return {
    "@type": "AggregateRating",
    ratingValue: rating.average.toFixed(2),
    reviewCount: rating.count,
    bestRating: 5,
    worstRating: 1,
  }
}

/**
 * A service page for search engines: what it is and the listed price range the
 * page itself shows, plus the way back to the home page. It says nothing about
 * availability or ratings, which depend on who is taking bookings.
 */
export function serviceJsonLd(template: ServiceTemplate) {
  const url = absoluteUrl(`/dich-vu/${template.id}`)
  const band = priceBand(template)
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Service",
        "@id": `${url}#service`,
        name: template.name,
        description: template.description,
        serviceType: categoryLabel(template.category),
        url,
        provider: { "@id": absoluteUrl("/#org"), "@type": "Organization", name: "360đẹp", url: absoluteUrl("/") },
        areaServed: { "@type": "Country", name: "Việt Nam" },
        ...(band ? { offers: { "@type": "AggregateOffer", priceCurrency: "VND", lowPrice: band[0], highPrice: band[1], offerCount: template.variants.length, url } } : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Trang chủ", item: absoluteUrl("/") },
          { "@type": "ListItem", position: 2, name: template.name, item: url },
        ],
      },
    ],
  }
}

/** Serializes JSON-LD without allowing user content to close its script tag. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}
