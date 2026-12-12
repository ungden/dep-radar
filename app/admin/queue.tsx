"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useNow } from "@/lib/clock"
import { Button } from "./ui"

export function useQueue<T>(read: () => Promise<T[]>, live = false) {
  const [result, setResult] = React.useState<{ read: typeof read; data?: T[]; error?: boolean }>()
  const [revision, reload] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    let stale = false,
      running = false
    const load = async () => {
      if (running) return
      running = true
      try {
        const data = await read()
        if (!stale) setResult({ read, data })
      } catch {
        if (!stale) setResult({ read, error: true })
      } finally {
        running = false
      }
    }
    const start = setTimeout(load, 200)
    const tick = () => {
      if (!document.hidden) void load()
    }
    const timer = live ? setInterval(tick, 15000) : undefined
    if (live) document.addEventListener("visibilitychange", tick)
    return () => {
      stale = true
      clearTimeout(start)
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [read, live, revision])
  return { rows: result?.read === read ? result.data : undefined, failed: result?.read === read && result.error, reload }
}

export function Pager({ page, next, setPage }: { page: number; next: boolean; setPage: (p: number) => void }) {
  if (!page && !next) return null
  return (
    <div className="flex items-center justify-center gap-4 py-3 text-meta">
      <Button variant="outline" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
        Trước
      </Button>
      Trang {page + 1}
      <Button variant="outline" size="sm" disabled={!next} onClick={() => setPage(page + 1)}>
        Tiếp
      </Button>
    </div>
  )
}

export function Countdown({ to }: { to: string }) {
  const now = useNow()
  const mins = Math.ceil(Math.abs(Date.parse(to) - now) / 60000)
  const late = Date.parse(to) < now
  return (
    <span className={late ? "text-danger" : "text-warning"}>
      {late ? "Quá" : "Còn"} {mins >= 60 ? Math.floor(mins / 60) + " giờ " : ""}
      {mins % 60} phút
    </span>
  )
}

export function LiveRefresh() {
  const router = useRouter()
  React.useEffect(() => {
    const refresh = () => {
      if (!document.hidden) router.refresh()
    }
    const id = setInterval(refresh, 15000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [router])
  return null
}
