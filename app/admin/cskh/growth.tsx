import Link from "next/link"
import { Card } from "../ui"
import { CopyMessage } from "./copy-message"
import { helpMessage, shareOf, stuckReason, type GrowthReport } from "@/lib/growth"
import { localDate } from "@/lib/utils"

const day = (at: string) => localDate(at).split("-").reverse().join("/")

/** Two funnels side by side and, below, the partners to call. */
export function Growth({ report, days }: { report: GrowthReport; days: number }) {
  const { steps, visits, partners, stuck } = report
  const customers: [string, number][] = [
    ["Xem dịch vụ", steps.service_viewed ?? 0],
    ["Mở đặt lịch", steps.opened ?? 0],
    ["Chọn giờ", steps.slot_chosen ?? 0],
    ["Xem xác nhận", steps.confirmation ?? 0],
    ["Lịch đã gửi", visits.created],
    ["Artist đã nhận", visits.accepted],
    ["Hoàn thành", visits.completed],
  ]
  const joined: [string, number][] = [
    ["Mở hồ sơ", partners.created],
    ["Có dịch vụ & giá", partners.services],
    ["Đủ thông tin", partners.ready],
    ["Đã gửi duyệt", partners.submitted],
    ["Đang hiện", partners.live],
  ]
  return (
    <>
      <div className="flex gap-4">
        {[7, 30].map((n) => (
          <Link key={n} aria-current={n === days ? "page" : undefined} className="py-2 text-meta font-semibold text-accent-dark hover:underline aria-[current=page]:underline" href={`/admin/cskh?tab=growth&days=${n}`}>
            {n} ngày qua
          </Link>
        ))}
      </div>
      <p className="text-body">Đang có <strong>{report.live}</strong> đối tác hiện với khách.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Funnel title="Khách: từ xem đến làm xong" rows={customers} note={`Số xem và mở màn đếm theo lượt, không gắn với người. ${steps.login ?? 0} lượt phải đăng nhập trước khi gửi, ${steps.failed ?? 0} lượt gặp lỗi khi gửi. Ngoài ra có ${visits.requests} yêu cầu tìm người chưa chọn Artist trước. Bước "Xem dịch vụ" bắt đầu đếm từ 24/12/2026.`} />
        <Funnel title="Đối tác: từ mở hồ sơ đến nhận khách" rows={joined} note={`Chỉ tính người mở hồ sơ trong ${days} ngày qua.`} />
      </div>
      <h2 className="text-lead font-bold">Đối tác cần gọi ({stuck.length})</h2>
      <p className="text-ink-soft">Người mới nhất ở trên. Danh sách có số điện thoại nên mỗi lần mở được ghi vào nhật ký.</p>
      {!stuck.length && <p className="rounded-xl border border-dashed border-line p-6 text-center text-ink-soft">Không có ai đang kẹt.</p>}
      {stuck.map((p) => (
        <Card key={p.id} className="space-y-1 p-4">
          <strong>{p.name || "Chưa đặt tên"} · {[p.district, p.city].filter(Boolean).join(", ")}</strong>
          <p>{stuckReason(p)}</p>
          {p.review_note && !p.published && <p className="whitespace-pre-line text-meta text-ink-soft">Đã góp ý: {p.review_note}</p>}
          <p className="text-meta text-ink-soft">
            {p.kind === "spa" ? "Spa" : "Artist"} · mở hồ sơ {day(p.created_at)} · đăng nhập gần nhất {p.last_sign_in_at ? day(p.last_sign_in_at) : "chưa rõ"} · đã nhắc trong app {p.reminders} lần
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            {p.phone && /^[+0-9 .()-]+$/.test(p.phone)
              ? <a className="py-2 text-meta font-semibold text-accent-dark hover:underline" href={"tel:" + p.phone.replace(/[^+0-9]/g, "")}>Gọi {p.phone}</a>
              : <span className="py-2 text-meta text-muted">Chưa có số điện thoại</span>}
            <CopyMessage text={helpMessage(p)} />
          </div>
        </Card>
      ))}
    </>
  )
}

function Funnel({ title, rows, note }: { title: string; rows: [string, number][]; note: string }) {
  const top = Math.max(1, ...rows.map(([, n]) => n))
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-bold">{title}</h2>
      <ol className="space-y-2">
        {rows.map(([label, n], i) => (
          <li key={label} className="text-meta">
            <div className="flex items-baseline justify-between gap-3">
              <span>{label}</span>
              <span className="tabular-nums"><strong className="text-body">{n}</strong>{i > 0 && shareOf(n, rows[i - 1][1]) && <span className="ml-2 text-ink-soft">{shareOf(n, rows[i - 1][1])} bước trước</span>}</span>
            </div>
            <div aria-hidden className="mt-1 h-2 rounded-full bg-subtle"><div className="h-2 rounded-full bg-accent" style={{ width: `${(n * 100) / top}%` }} /></div>
          </li>
        ))}
      </ol>
      <p className="text-meta text-ink-soft">{note}</p>
    </Card>
  )
}
