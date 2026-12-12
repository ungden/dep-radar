import * as React from "react"
import { useFocusEffect } from "expo-router"

/**
 * A read that belongs to one screen: loads when the screen gains focus,
 * refreshes on pull, and keeps the last good value while it reloads. A
 * refresh signal (e.g. unread count) doesn't change the record's identity.
 */
export function useAsync<T>(load: (() => Promise<T>) | null, deps: React.DependencyList, refreshSignal?: unknown) {
  // A result may survive a retry, never a change of account or record.
  const enabled = Boolean(load)
  const initial = React.useMemo(() => ({
    value: undefined as T | undefined,
    error: null as string | null,
    loading: enabled,
    refreshing: false,
  }), [enabled, ...deps])
  const [state, setState] = React.useState(initial)
  const loadRef = React.useRef(load)
  loadRef.current = load
  const active = React.useRef(initial)
  const seq = React.useRef(0)
  React.useLayoutEffect(() => {
    active.current = initial
    setState(initial)
    return () => { ++seq.current }
  }, [initial])

  const run = React.useCallback(async (pull = false) => {
    const fn = loadRef.current
    if (!fn || initial !== active.current) return
    const request = ++seq.current
    setState((s) => ({ ...s, loading: s.value === undefined, refreshing: pull }))
    try {
      const value = await fn()
      if (request === seq.current) setState({ value, error: null, loading: false, refreshing: false })
    } catch (e) {
      if (request !== seq.current) return
      const error = e instanceof Error ? e.message : "Có lỗi xảy ra."
      setState((s) => ({ ...s, error, loading: false, refreshing: false }))
    }
  }, [initial])

  const setValue = React.useCallback((next: React.SetStateAction<T | undefined>) => {
    if (initial !== active.current) return
    ++seq.current
    setState((s) => ({
      ...s,
      value: typeof next === "function" ? (next as (prev: T | undefined) => T | undefined)(s.value) : next,
      loading: false,
      refreshing: false,
    }))
  }, [initial])

  useFocusEffect(
    React.useCallback(() => {
      void run()
    }, [run, refreshSignal]),
  )

  return { ...(active.current === initial ? state : initial), reload: () => run(false), refresh: () => run(true), setValue }
}
