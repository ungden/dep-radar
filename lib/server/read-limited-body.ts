/**
 * Node handlers only. Stop reading as soon as the real byte count exceeds
 * the limit, including when Content-Length is absent or stale. A read error
 * still propagates so callers can distinguish an outage from oversized data.
 */
export async function readLimitedBody(source: Request | Response, limit: number): Promise<Buffer | null> {
  if (Number(source.headers.get("content-length")) > limit) {
    void source.body?.cancel().catch(() => {})
    return null
  }
  if (!source.body) return Buffer.alloc(0)
  const reader = source.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks, total)
      total += value.byteLength
      if (total > limit) {
        void reader.cancel().catch(() => {})
        return null
      }
      if (value.byteLength) chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
}
