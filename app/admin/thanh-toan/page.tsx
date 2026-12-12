import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { manageBookingMoney } from "@/lib/api/marketplace-money"
import { MoneyDesk } from "./money-desk"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Thu và chi lịch hẹn", robots: { index: false, follow: false } }

export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = Math.max(0, Number.parseInt((await searchParams).page ?? "0", 10) || 0)
  const r = await manageBookingMoney("read", null, { offset: page * 100 })
  if (!r.ok) notFound()
  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 md:px-8">
      <header>
        <Link href="/admin?tab=finance" className="inline-flex min-h-11 items-center text-meta font-semibold text-accent-dark">
          ← Tài chính
        </Link>
        <h1 className="text-[30px] font-bold">Thu và chi lịch hẹn</h1>
        <p className="text-ink-soft">
          QR thu tiền khách qua SePay. Khoản hoàn và khoản chi được nhân viên đối soát với giao dịch ngân hàng.
        </p>
      </header>
      <Link href="/admin/cskh?tab=ledger" className="inline-block py-2 font-bold text-accent-dark">
        Sổ QR và các khoản chưa yêu cầu chi →
      </Link>
      <MoneyDesk initial={r.data} />
      <nav className="flex justify-center gap-5 py-3 text-accent-dark">
        {page > 0 && <Link href={`?page=${page - 1}`}>← Trước</Link>}
        <span>
          Trang {page + 1} · {r.data.count} khoản
        </span>
        {(page + 1) * 100 < r.data.count && <Link href={`?page=${page + 1}`}>Tiếp →</Link>}
      </nav>
    </main>
  )
}
