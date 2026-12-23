import { cache } from "react"
import type { Metadata, Viewport } from "next"
import "@fontsource-variable/inter"
import "@fontsource-variable/fraunces"
import "./globals.css"

import { ServerClock } from "@/lib/clock"
import { AppShell } from "@/components/layout/app-shell"
import { SITE_URL } from "@/lib/env"
import { UnregisterServiceWorker } from "@/components/register-sw"
import { ReferralCapture } from "@/components/referral-capture"
import { StoreProvider } from "@/lib/store"
import { headers } from "next/headers"
import { emptySnapshot, loadDeskSnapshot, loadSnapshot } from "@/lib/api/snapshot"
import { backendEnabled } from "@/lib/supabase/env"

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "360đẹp",
  // "Add to Home Screen" on iPhone: the name under the icon.
  appleWebApp: { capable: true, title: "360đẹp", statusBarStyle: "default" },
  title: {
    default: "360đẹp · Makeup, nail, làm đẹp và chụp ảnh tại nhà",
    template: "%s | 360đẹp",
  },
  description:
    "Đặt Artist makeup, nail, chăm sóc da, làm tóc, chụp ảnh và quay clip ngắn đến tận nơi. Giá niêm yết, chọn giờ và đặt lịch nhanh, khách không trả phí nền tảng.",
  icons: {
    icon: [
      { url: "/brand/favicon.svg", type: "image/svg+xml" },
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    // iPhone "Add to Home Screen" uses this; without it iOS shows a screenshot.
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180" }],
  },
  twitter: { card: "summary_large_image" },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "360đẹp",
    title: "360đẹp · Lên hình đẹp, theo cách của bạn",
    description: "Đặt Artist làm đẹp và chụp ảnh đến tận nơi, giá niêm yết.",
  },
}

export const viewport: Viewport = {
  themeColor: "#FAF8F5",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

// Keep the timestamp stable across server render retries for this request.
const requestTime = cache(() => Date.now())

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // One server read per navigation feeds every screen; see lib/api/snapshot.ts.
  // The desk reads its own data; it only needs who is signed in (middleware sets x-pathname).
  const desk = /^\/admin(\/|$)/.test((await headers()).get("x-pathname") ?? "")
  const snapshot = backendEnabled ? await (desk ? loadDeskSnapshot() : loadSnapshot()) : { ...emptySnapshot, catalogError: true, worksError: true }
  return (
    <html lang="vi">
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2 focus:text-body focus:shadow"
        >
          Bỏ qua, tới nội dung chính
        </a>
        <UnregisterServiceWorker />
        <StoreProvider snapshot={snapshot}>
          <ServerClock initial={requestTime()}>
            <AppShell>{children}</AppShell>
          </ServerClock>
          <ReferralCapture />
        </StoreProvider>
      </body>
    </html>
  )
}
