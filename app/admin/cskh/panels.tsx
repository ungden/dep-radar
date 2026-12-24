import Link from "next/link"
import { formatPrice, localDate, localTime } from "@/lib/utils"
import { Card, inputClass } from "../ui"
import { Countdown, LiveRefresh } from "../queue"
import { CaseForm, Invite, Lookup, Seat, type Staff, type Ticket } from "./controls"

type Team = { id: string; name: string }[]
type Cases = { team: Team; items: Ticket[] }
type Job = {
  id: string
  customer_id: string
  customer: string
  phone: string
  city: string
  district: string
  price: number
  quantity: number
  service: string
  status: string
  starts_at: string
  notified: number
  followup: string | null
  owner: string
  note: string
  candidates: { id: string; display_name: string; district: string; phone: string; price: number }[]
}
type Entry = {
  id: string
  memo: string
  amount: number
  due: number
  paid_at: string | null
  expires_at: string
  inbound_ref: string
  outgoing: number
  bank_ref: string
  sent_at: string
  kind: string
  state: string
  handler: string
  status: string
  mismatch: boolean
  disputed: boolean
}
type Insights = {
  funnel: Record<string, number>
  demand: {
    city: string
    district: string
    service: string
    hour: number
    requests: number
    booked: number
    missed: number
    unreached: number
    completed: number
  }[]
  providers: {
    slug: string
    display_name: string
    city: string
    district: string
    accepting_jobs: boolean
    hours_confirmed: boolean
    published: boolean
    avatar: boolean
    works: number
    services: number
    visits: number
    completed: number
    cancelled: number
    expired: number
    late: number
    reports: number
    no_show: number
  }[]
}
export type Access = { role: "admin" | "support" | "dispatch" | "finance"; me: string }
export type Params = { customer?: string; filter?: string; tab?: string; page?: string; q?: string; days?: string; job?: string }
export type Read = <T>(action: string, p: Record<string, unknown>) => Promise<T>
const tabs = {
  desk: "Lịch cần xử lý",
  cases: "Gọi lại & giao ca",
  growth: "Phễu & đối tác kẹt",
  dispatch: "Điều phối",
  ledger: "Đối soát QR",
  insights: "Kinh doanh & rủi ro",
  team: "Phân quyền",
}
const states = { new: "Mới", called: "Đã gọi", callback: "Hẹn gọi lại", won: "Đã đặt", lost: "Không đặt", done: "Đã xử lý" }
const visits: Record<string, string> = {
  pending: "Chờ nhận",
  confirmed: "Đã nhận",
  in_progress: "Đang làm",
  completed: "Hoàn thành",
  cancelled: "Đã hủy",
  declined: "Từ chối",
  expired: "Hết hạn",
  no_show: "Vắng mặt",
}
const when = (s: string) => localTime(s) + " · " + localDate(s)
const empty = (
  <p className="rounded-xl border border-dashed border-line p-6 text-center text-ink-soft">Chưa có dữ liệu trong nhóm này.</p>
)
const link = "py-2 text-meta font-semibold text-accent-dark hover:underline"
const contact = (s: string) =>
  s && /^[+0-9 .()-]+$/.test(s) ? (
    <a className={link} href={"tel:" + s.replace(/[^+0-9]/g, "")}>
      {s}
    </a>
  ) : (
    "Chưa có SĐT"
  )

export function navigation(role: Access["role"]) {
  return Object.entries(tabs).filter(
    ([key]) =>
      role === "admin" ||
      (role === "finance" ? key === "ledger" : ["desk", "cases"].includes(key) || (role === "dispatch" && key === "dispatch")),
  )
}
export function Navigation({ role, tab }: { role: Access["role"]; tab: string }) {
  return (
    <nav className="flex flex-wrap gap-2 border-b border-line pb-4">
      {role === "admin" && (
        <Link className={link + " mr-2"} href="/admin">
          ← Tổng quan
        </Link>
      )}
      {navigation(role).map(([key, label]) => (
        <Link
          key={key}
          href={`/admin/cskh?tab=${key}`}
          aria-current={tab === key ? "page" : undefined}
          className="rounded-lg bg-subtle px-3 py-2 text-meta font-semibold aria-[current=page]:bg-accent aria-[current=page]:text-white"
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
export function Pages({ params, page, more }: { params: Params; page: number; more: boolean }) {
  const url = (n: number) => "/admin/cskh?" + new URLSearchParams({ ...params, page: String(n) })
  return (
    <div className="flex items-center justify-center gap-4">
      {page > 0 && (
        <Link className={link} href={url(page - 1)}>
          ← Trước
        </Link>
      )}
      {(page > 0 || more) && <span>Trang {page + 1}</span>}
      {more && (
        <Link className={link} href={url(page + 1)}>
          Tiếp →
        </Link>
      )}
    </div>
  )
}
export async function Panels({
  params,
  access,
  read,
  page,
  tab,
}: {
  params: Params
  access: Access
  read: Read
  page: number
  tab: string
}) {
  const { me, role } = access
  const offset = page * 50
  const { customer, filter, q = "" } = params
  const pages = (more: boolean) => <Pages params={params} page={page} more={more} />
  const filters = (list: Record<string, string>, active: string, placeholder?: string) => (
    <form className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="tab" value={tab} />
      {customer && <input type="hidden" name="customer" value={customer} />}
      {placeholder && (
        <input
          defaultValue={q}
          name="q"
          maxLength={100}
          className={inputClass + " max-w-sm"}
          placeholder={placeholder}
          aria-label={placeholder}
        />
      )}
      {!!Object.keys(list).length && (
        <select className={inputClass + " max-w-56"} name="filter" aria-label="Lọc" defaultValue={active}>
          {Object.entries(list).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      )}
      <button className={link}>Lọc kết quả</button>
    </form>
  )
  if (tab === "team") {
    const staff = await read<Staff[]>("team", {})
    return (
      <>
        <Card className="space-y-3 p-4">
          <h2 className="font-bold">Cấp quyền cho tài khoản đã đăng ký</h2>
          <p>
            CSKH tra cứu, đặt hộ và giao ca. Điều phối có thêm quyền liên hệ và mời đối tác. Kế toán chỉ xem sổ QR. Quản trị viên
            giữ quyền chi tiền và cấu hình.
          </p>
          <Lookup assign />
        </Card>
        {staff.length === 0 && empty}
        {staff.map((x) => (
          <Card key={x.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
            <span>
              {x.name} · {x.phone} {x.suspended && "· Đang khóa"}
            </span>
            <Seat key={x.role} person={x} current={x.role} />
          </Card>
        ))}
      </>
    )
  }
  if (tab === "cases") {
    const active = filter || "active"
    const { items, team } = await read<Cases>("cases", { customer, filter: active, offset })
    return (
      <>
        <LiveRefresh />
        {customer ? (
          <Card className="p-4">
            <Link className={link} href={`/admin/cskh?customer=${customer}`}>
              Xem lịch sử khách →
            </Link>
            <CaseForm me={me} customer={customer} job={params.job} team={team} />
          </Card>
        ) : (
          <Lookup />
        )}
        {filters({ active: "Chưa đóng", mine: "Của tôi", due: "Đến hạn gọi", ...states, all: "Tất cả" }, active)}
        {!items.length && empty}
        {items.slice(0, 50).map((x) => (
          <Card key={x.id} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={`/admin/cskh?customer=${x.customer_id}`} className={link}>
                {x.customer || "Khách hàng"} →
              </Link>
              <strong>
                {states[x.state]} · {x.owner || "Chưa giao"} {x.suspended && "· Đã khóa"}
              </strong>
            </div>
            {x.due_at && (
              <p>
                {when(x.due_at)} · <Countdown to={x.due_at} />
              </p>
            )}
            {x.job_id && <p className="text-meta text-muted">Yêu cầu #{x.job_id.slice(0, 8)}</p>}
            <p className="whitespace-pre-wrap break-words">{x.note}</p>
            {(role === "admin" || !x.owner_id || x.owner_id === me || x.suspended) && (
              <details>
                <summary className={link + " cursor-pointer"}>Ghi kết quả hoặc bàn giao</summary>
                <CaseForm key={x.version} me={me} team={team} customer={x.customer_id} item={x} />
              </details>
            )}
          </Card>
        ))}
        {pages(items.length > 50)}
      </>
    )
  }
  if (tab === "dispatch") {
    const jobs = await read<Job[]>("dispatch", { q, offset: page * 20 })
    return (
      <>
        <LiveRefresh />
        <p>
          Ưu tiên giờ hẹn gần nhất. Tự cập nhật 15 giây. Đối tác tự xác nhận trong app. Bao gồm yêu cầu vừa hết hạn trong hai giờ
          qua.
        </p>
        {filters({}, "", "Quận, thành phố hoặc dịch vụ")}
        {!jobs.length && empty}
        {jobs.slice(0, 20).map((j) => (
          <Card key={j.id} className="space-y-3 p-4">
            <div className="flex flex-wrap justify-between gap-2 font-bold">
              <span>
                {j.service} × {j.quantity} · {formatPrice(j.price * j.quantity)}
              </span>
              {j.status === "open" ? <Countdown to={j.starts_at} /> : <span className="text-danger">Hết hạn</span>}
            </div>
            <p>
              {when(j.starts_at)} · {j.district}, {j.city} · #{j.id.slice(0, 8)}
            </p>
            <p>
              {j.customer} · {contact(j.phone)}
            </p>
            <Link href={`/admin/cskh?tab=cases&customer=${j.customer_id}${j.followup ? "" : "&job=" + j.id}`} className={link}>
              {j.followup ? (j.owner || "Chưa giao") + " · " + j.note : "Nhận xử lý và ghi cuộc gọi"} →
            </Link>
            {j.status === "open" && (
              <div className="divide-y divide-line">
                <p className="py-2 font-semibold">
                  Đã báo {j.notified} đối tác ·{" "}
                  {j.candidates.length ? "Gợi ý phù hợp giờ, giá và khu vực" : "Chưa có người phù hợp"}
                </p>
                {j.candidates.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span>
                      {c.display_name} · {c.district} · {formatPrice(c.price)} · {contact(c.phone)}
                    </span>
                    <Invite job={j.id} id={c.id} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
        {pages(jobs.length > 20)}
      </>
    )
  }
  if (tab === "ledger") {
    const items = await read<Entry[]>("ledger", { filter: filter || "", q, offset })
    return (
      <>
        {role === "admin" && (
          <Link href="/admin/thanh-toan" className={link}>
            Xử lý khoản chi và hoàn tiền →
          </Link>
        )}
        {filters(
          { "": "Mọi hóa đơn", held: "Đã thu, chưa chi", sent: "Đã chi hoặc hoàn", unpaid: "Chưa thu" },
          filter || "",
          "Mã lịch, nội dung QR, mã ngân hàng",
        )}
        {!items.length && empty}
        {items.slice(0, 50).map((x) => (
          <Card key={x.id} className="space-y-2 break-words p-4">
            <div className="flex flex-wrap justify-between gap-2 font-bold">
              <span>
                {x.memo} · {formatPrice(x.amount)}
              </span>
              <span>
                {x.sent_at
                  ? x.kind === "refund"
                    ? "Đã hoàn khách"
                    : "Đã chi đối tác"
                  : x.state === "processing"
                    ? "Đang xử lý"
                    : x.state === "queued"
                      ? "Chờ chuyển"
                      : x.paid_at
                        ? "Đã thu, chưa yêu cầu chi"
                        : "Chưa thu"}
              </span>
            </div>
            <p>
              {visits[x.status] || x.status} ·{" "}
              {role === "admin" ? (
                <Link href={`/admin/bookings/${x.id}`} className={link}>
                  {x.id}
                </Link>
              ) : (
                x.id
              )}
            </p>
            {x.paid_at ? (
              <p>
                Thu {when(x.paid_at)} · {x.inbound_ref} {!x.sent_at && <>· Giữ từ {when(x.paid_at)}</>}
              </p>
            ) : (
              <p>Hạn QR {when(x.expires_at)}</p>
            )}
            {x.handler && <p>Phụ trách · {x.handler}</p>}
            {x.sent_at && (
              <p>
                Chuyển {formatPrice(x.outgoing)} · {when(x.sent_at)} · {x.bank_ref}
              </p>
            )}
            {(x.disputed || x.mismatch || x.due !== x.amount || (x.sent_at && x.outgoing !== x.amount)) && (
              <strong className="text-danger">
                {x.disputed ? "Đang tranh chấp" : "Lệch trạng thái hoặc số tiền"} · Kiểm tra trước khi chi
              </strong>
            )}
          </Card>
        ))}
        {pages(items.length > 50)}
      </>
    )
  }
  const days = params.days === "7" ? 7 : 30
  const { funnel, demand, providers } = await read<Insights>("insights", { days, offset })
  return (
    <>
      <div className="flex gap-4">
        {[7, 30].map((n) => (
          <Link key={n} className={link + " " + (days === n ? "underline" : "")} href={`/admin/cskh?tab=insights&days=${n}`}>
            {n} ngày qua
          </Link>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {Object.entries({
          opened: "Mở đặt",
          slot_chosen: "Chọn giờ",
          confirmation: "Xác nhận",
          created: "Tạo lịch",
          failed: "Lỗi gửi",
        }).map(([k, label]) => (
          <Card key={k} className="p-4">
            {label}
            <strong className="block text-[24px]">{funnel[k] || 0}</strong>
          </Card>
        ))}
      </div>
      <p>
        Lượt tạo trên lượt mở {funnel.opened ? (((funnel.created || 0) * 100) / funnel.opened).toFixed(1) + "%" : "—"}. Đếm theo
        lượt mở màn hình, có thể vừa gặp lỗi vừa đặt được.
      </p>
      <h2 className="text-lead font-bold">Yêu cầu tìm người theo nơi và giờ hẹn</h2>
      {!demand.length && empty}
      {demand.slice(0, 50).map((x, i) => (
        <Card key={i} className="p-4">
          <strong>
            {x.service} · {x.district}, {x.city} · {x.hour}h
          </strong>
          <p>
            {x.requests} yêu cầu · {x.booked} có người nhận · {x.completed} hoàn thành · {x.missed} đóng hoặc hết hạn chưa có
            người · {x.unreached} chưa báo được ai
          </p>
        </Card>
      ))}
      <h2 className="text-lead font-bold">Nguồn cung và ca cần xem xét</h2>
      <p>Tính theo ngày tạo lịch. Trễ tính từ 15 phút sau giờ hẹn. Cần xem từng ca trước khi kết luận trách nhiệm.</p>
      {!providers.length && empty}
      {providers.slice(0, 50).map((x) => (
        <Card key={x.slug} className="space-y-1 p-4">
          <strong>
            {x.display_name} · {x.district}, {x.city}
          </strong>
          <p>
            {!x.published ? "Chưa công khai" : x.accepting_jobs ? "Đang nhận" : "Tạm nghỉ"} · {x.services} dịch vụ · {x.works} bài
            mẫu {!x.avatar && "· Thiếu ảnh"} {!x.hours_confirmed && "· Chưa xác nhận giờ"}
          </p>
          <p>
            {x.completed}/{x.visits} hoàn thành · {x.cancelled} từ chối hoặc tự hủy · {x.expired} hết hạn · {x.late} trễ ·{" "}
            {x.no_show} vắng · {x.reports} phản ánh
          </p>
        </Card>
      ))}
      {pages(providers.length > 50 || demand.length > 50)}
    </>
  )
}
