"use client"

import * as React from "react"

const Clock = React.createContext<number | null>(null)

/** The first client render must use the exact instant used for the HTML.
 * Advance it by elapsed time, independent of the device's wall clock. One
 * timer serves all countdowns, including lists with many booking cards. */
export function ServerClock({ initial, children }: React.PropsWithChildren<{ initial: number }>) {
  const [tick, setTick] = React.useState({ initial, now: initial })
  React.useEffect(() => {
    const start = performance.now()
    const update = () => {
      if (!document.hidden) setTick({ initial, now: initial + Math.floor(performance.now() - start) })
    }
    const timer = setInterval(update, 30_000)
    document.addEventListener("visibilitychange", update)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", update)
    }
  }, [initial])
  return <Clock.Provider value={tick.initial === initial ? tick.now : initial}>{children}</Clock.Provider>
}

export function useNow() {
  const now = React.useContext(Clock)
  const [fallback] = React.useState(() => now ?? Date.now())
  return now ?? fallback
}
