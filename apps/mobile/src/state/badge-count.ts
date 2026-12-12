import * as React from "react"
import { AppState } from "react-native"

/**
 * A count for a tab badge: read now, every minute while the app is open, and
 * when it comes back to the foreground. Failures keep the last count.
 */
export function useBadgeCount(load: (() => Promise<number>) | null, key: unknown) {
  const [count, setCount] = React.useState<{ key: unknown; value: number } | null>(null)
  const loadRef = React.useRef(load)
  loadRef.current = load
  React.useEffect(() => {
    if (!load) return
    let live = true
    let pending = false
    const read = async () => {
      if (pending || !live || !loadRef.current || AppState.currentState !== "active") return
      pending = true
      try {
        const value = await loadRef.current()
        if (live) setCount((prev) => prev?.key === key && prev?.value === value ? prev : { key, value })
      } catch { /* Keep the last successful count while offline. */ }
      finally { pending = false }
    }
    read()
    const t = setInterval(read, 60_000)
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") read() })
    return () => {
      live = false
      clearInterval(t)
      sub.remove()
    }
  }, [key, Boolean(load)])
  return load && count && count.key === key ? count.value : 0
}
