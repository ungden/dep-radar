import type { Metadata } from "next"
import { ProsPageView } from "./pros-view"

export const metadata: Metadata = {
  title: "Chọn Artist gần bạn",
  description: "Artist làm đẹp và chụp ảnh gần bạn: xem giá, đánh giá thật và tác phẩm trước khi đặt.",
  alternates: { canonical: "/pros" },
}

export default function Page() {
  return <ProsPageView />
}
