import AsyncStorage from "@react-native-async-storage/async-storage"
import type { PublicData } from "./public"

/**
 * The last good catalogue per city, so the app opens with something on
 * screen and still works (read-only) when the network does not. AsyncStorage,
 * not SecureStore: this is public data and too big for the Keychain.
 */
const VERSION = 2
const key = (city: string | null) => `dep360.public.v${VERSION}.${city ?? "all"}`

/** Old city snapshots could include the last viewer's unpublished portfolio. */
export async function purgeLegacyCache() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith("dep360.public.v1."))
    if (keys.length) await AsyncStorage.multiRemove(keys)
  } catch {
    // Never read v1, even if this device cannot delete it on this launch.
  }
}

export interface Cached {
  savedAt: number
  data: PublicData
}

export async function readCache(city: string | null): Promise<Cached | null> {
  try {
    const raw = await AsyncStorage.getItem(key(city))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Cached
    const data = parsed?.data
    return Number.isFinite(parsed?.savedAt) && Array.isArray(data?.pros) && Array.isArray(data.works)
      && Array.isArray(data.reviews) && Array.isArray(data.services) && data.stats ? parsed : null
  } catch {
    return null
  }
}

export async function writeCache(city: string | null, data: PublicData) {
  try {
    await AsyncStorage.setItem(key(city), JSON.stringify({ savedAt: Date.now(), data } satisfies Cached))
  } catch {
    // Full or unavailable: the next launch simply waits for the network.
  }
}
