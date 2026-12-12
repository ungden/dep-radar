"use client"

import * as React from "react"
import Link from "next/link"
import { Button, inputClass } from "../ui"
import { operate } from "./actions"

const labels = { new: "Mới", called: "Đã gọi", callback: "Hẹn gọi lại", won: "Đã đặt", lost: "Không đặt", done: "Đã xử lý" }
const roles = { support: "CSKH", dispatch: "Điều phối", finance: "Kế toán" }
type Person = { id: string; name: string | null; tail?: string }
export type Ticket = {
  id: string
  version: number
  owner_id: string | null
  owner: string
  customer_id: string
  customer: string
  job_id: string | null
  state: keyof typeof labels
  due_at: string | null
  note: string
  suspended: boolean
}
export type Staff = Person & { role: keyof typeof roles; phone: string; suspended: boolean }

function useOperation() {
  const [message, setMessage] = React.useState("")
  const [busy, start] = React.useTransition()
  const run = (
    action: Parameters<typeof operate>[0],
    data: Record<string, unknown>,
    done: string,
    after?: (rows: Person[]) => void,
  ) => {
    setMessage("")
    start(async () => {
      try {
        const result = await operate(action, data)
        if (!result.ok) {
          setMessage(result.message)
          return
        }
        setMessage(done)
        after?.(result.data)
      } catch {
        setMessage("Mất kết nối. Tải lại để kiểm tra trước khi thử lại.")
      }
    })
  }
  return {
    run,
    busy,
    status: message && (
      <p role="status" className="py-1 text-meta font-semibold">
        {message}
      </p>
    ),
  }
}

export function Lookup({ assign = false }: { assign?: boolean }) {
  const [found, setFound] = React.useState<Person[]>()
  const { run, busy, status } = useOperation()
  return (
    <div className="space-y-2">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setFound(undefined)
          run("find", { q: new FormData(e.currentTarget).get("q") }, "", setFound)
        }}
      >
        <input
          required
          className={inputClass + " min-w-0 flex-1"}
          name="q"
          placeholder={assign ? "Số điện thoại nhân viên" : "Số điện thoại đầy đủ hoặc mã lịch"}
          aria-label="Tra tài khoản"
          maxLength={100}
          disabled={busy}
          onChange={() => setFound(undefined)}
        />
        <Button type="submit" disabled={busy}>
          Tra cứu
        </Button>
      </form>
      {status}
      {found?.length === 0 && <p>Không tìm thấy tài khoản.</p>}
      {found?.map((x) => (
        <div className="flex flex-wrap items-center justify-between gap-2" key={x.id}>
          <span>
            {x.name || "Chưa có tên"} · đuôi {x.tail} · {x.id.slice(0, 8)}
          </span>
          {assign ? (
            <Seat person={x} />
          ) : (
            <Link className="font-bold text-accent-dark" href={`/admin/cskh?customer=${x.id}`}>
              Xem khách và tạo việc →
            </Link>
          )}
        </div>
      ))}
    </div>
  )
}

export function Seat({ person, current }: { person: Person; current?: Staff["role"] }) {
  const { run, busy, status } = useOperation()
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const filter = String(new FormData(e.currentTarget).get("role"))
        const action = filter === "remove" ? "Thu quyền" : "Cấp quyền " + roles[filter as Staff["role"]]
        if (window.confirm(action + " cho " + (person.name || person.id) + "?"))
          run("team", { id: person.id, filter }, "Đã cập nhật quyền.")
      }}
    >
      <select name="role" aria-label="Vai trò" className={inputClass + " max-w-40"} defaultValue={current}>
        {Object.entries(roles).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
        {current && <option value="remove">Thu quyền</option>}
      </select>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        Lưu quyền
      </Button>
      {status}
    </form>
  )
}

export function Invite({ job, id }: { job: string; id: string }) {
  const { run, busy, status } = useOperation()
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => {
          if (window.confirm("Gửi thông báo mời đối tác xem và tự nhận yêu cầu này?"))
            run("invite", { job, id }, "Đã gửi lời mời.")
        }}
      >
        Mời nhận việc
      </Button>
      {status}
    </div>
  )
}

export function CaseForm({
  customer,
  team,
  me,
  item,
  job,
}: {
  customer: string
  team: Person[]
  me: string
  item?: Ticket
  job?: string
}) {
  const [state, setState] = React.useState(item?.state ?? "new")
  const { run, busy, status } = useOperation()
  const due = item?.due_at ? new Date(Date.parse(item.due_at) + 7 * 3600000).toISOString().slice(0, 16) : ""
  return (
    <form
      className="grid gap-3 pt-3 text-meta sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const fd = new FormData(form)
        run(
          "save",
          {
            id: item?.id,
            version: item?.version,
            customer,
            owner: fd.get("owner"),
            filter: state,
            note: fd.get("note"),
            due: state === "callback" ? fd.get("due") + ":00+07:00" : null,
            job,
          },
          "Đã ghi vào lịch sử hỗ trợ.",
          () => {
            if (!item) {
              form.reset()
              setState("new")
            }
          },
        )
      }}
    >
      <label>
        Phụ trách
        <select name="owner" className={inputClass} defaultValue={item?.suspended ? me : item?.owner_id || me} required>
          {team.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name || t.id.slice(0, 8)} {me === t.id ? "(tôi)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        Kết quả
        <select className={inputClass} value={state} onChange={(e) => setState(e.target.value as Ticket["state"])}>
          {Object.entries(labels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {state === "callback" && (
        <label>
          Gọi lại (giờ Việt Nam)
          <input type="datetime-local" name="due" required defaultValue={due} className={inputClass} />
        </label>
      )}
      <textarea
        className={inputClass + " min-h-20 sm:col-span-3"}
        name="note"
        required
        maxLength={800}
        aria-label="Ghi chú xử lý"
        placeholder="Kết quả liên hệ và việc cần làm tiếp"
      />
      <Button type="submit" disabled={busy}>
        {item ? "Cập nhật ca" : "Tạo việc"}
      </Button>
      {status}
    </form>
  )
}
