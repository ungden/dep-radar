"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { fetchPartnerSetup } from "@/lib/api/actions"
import { partnerProgress, partnerProgressText, type PartnerSetup } from "@/lib/partner"
import { useApp } from "@/lib/store"
import { ButtonLink, Card } from "@/components/ui"

export function PartnerProgress() {
  const state = useApp()
  const path = usePathname()
  const [setup, setSetup] = React.useState<PartnerSetup | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let live = true
    void fetchPartnerSetup().then((data) => { if (live) { setSetup(data); setError(null) } }).catch((e: Error) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [state.session?.proId, state.myServices, state.myWorks])
  if (error) return <p role="alert" className="mb-4 text-body text-danger">{error}</p>
  if (!setup?.profile) return null
  const steps = partnerProgress(setup, state.platform?.studioBookingOpen)
  const next = steps.find((s) => !s.done)
  const left = setup.profile.published ? "" : partnerProgressText(steps)
  return (
    <Card className="mb-5 p-4">
      <p className="font-semibold">{setup.profile.published ? "Quản lý hồ sơ đối tác" : left || "Hồ sơ đối tác"}</p>
      <p className="mt-1 text-label text-muted">{left ? "Khách đặt được ngay khi 360đẹp duyệt xong, thường trong 24 giờ. Mỗi bước được lưu, làm tiếp lúc nào cũng được." : `${steps.filter((s) => s.done).length}/${steps.length} bước đã xong.`}</p>
      <ol className="mt-3 flex flex-wrap gap-2">
        {steps.map((s, i) => <li key={s.label}><Link href={s.href} aria-current={s === next ? "step" : undefined} className={`inline-flex min-h-12 items-center rounded-full border px-3 text-label ${s.done ? "border-success/30 bg-success/5 text-success" : s === next ? "border-accent text-accent" : "border-line text-muted"}`}>{s.done ? "✓" : i + 1} {s.label}</Link></li>)}
      </ol>
      {/* Not on the page it would lead to: the next thing to do is already below. */}
      {left && next && next.href !== path && <ButtonLink href={next.href} className="mt-4 w-full sm:w-auto">{next.key === "submit" ? "Gửi duyệt" : `Làm tiếp: ${next.label}`}</ButtonLink>}
      {setup.profile.review_status === "pending" && <p className="mt-2 text-body text-ink-soft">Hồ sơ đang chờ duyệt. Bạn sẽ nhận thông báo khi có kết quả.</p>}
      {setup.profile.review_note && <p className="mt-2 whitespace-pre-line text-body text-warning">{setup.profile.review_note}</p>}
    </Card>
  )
}
