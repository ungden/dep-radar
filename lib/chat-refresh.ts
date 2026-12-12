/**
 * A message, its notification and the acknowledgement of an open chat can
 * arrive together. Batch those reads and allow one trailing refresh if the
 * server is still counting. A cancelled account's result must never commit.
 */
export function chatRefresh<T>(read: () => Promise<T>, apply: (value: T) => void, onError?: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let pending = false
  let generation = 0

  function schedule() {
    pending = true
    if (running || timer !== undefined) return
    timer = setTimeout(async () => {
      timer = undefined
      running = true
      pending = false
      const started = generation
      try {
        const value = await read()
        if (generation === started) apply(value)
      } catch {
        // Keep the last successful result while offline.
        if (generation === started) onError?.()
      } finally {
        if (generation === started) {
          running = false
          if (pending) schedule()
        }
      }
    }, 150)
  }

  function cancel() {
    generation++
    clearTimeout(timer)
    timer = undefined
    running = false
    pending = false
  }

  return { schedule, cancel }
}
