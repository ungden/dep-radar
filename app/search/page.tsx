import type { Metadata } from "next"
import { SearchPageView } from "./search-view"

export const metadata: Metadata = {
  title: "Tìm dịch vụ",
  description: "Tìm dịch vụ làm đẹp, chụp ảnh và Artist gần bạn, giá niêm yết.",
  alternates: { canonical: "/search" },
  // Result pages for a query are endless near-duplicates; index the page, not the queries.
  robots: { index: true, follow: true },
}

export default function Page() {
  return <SearchPageView />
}
