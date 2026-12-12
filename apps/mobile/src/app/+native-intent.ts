/** Validate native links before Expo Router extracts the route and query.
 * Keep the original encoding for OAuth codes, nested URLs and Vietnamese text. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  if (typeof path !== "string") return null
  try {
    if (path.includes("%")) decodeURIComponent(path)
    return path
  } catch {
    // Ignore malformed escapes or invalid UTF-8 without logging private URLs.
    return null
  }
}
