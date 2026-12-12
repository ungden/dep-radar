import { watchStudioBookingSetting } from "@shared/booking-features"
import * as React from "react"
import { AppState as NativeAppState } from "react-native"
import * as AppleAuthentication from "expo-apple-authentication"
import * as Crypto from "expo-crypto"
import * as Location from "expo-location"
import * as SecureStore from "expo-secure-store"
import * as WebBrowser from "expo-web-browser"
import { makeRedirectUri } from "expo-auth-session"
import type { Session } from "@supabase/supabase-js"
import { chatRefresh, distanceFromPointKm, parseIdentifier, phoneEmail, travelDistanceKm, type LatLng } from "@/shared"
import { setMyPhone, switchRole as writeRole } from "@/data/actions"
import { signInWithPassword as passwordSignIn, signUpWithPassword as passwordSignUp, type AuthResult } from "@/data/auth"
import { purgeLegacyCache, readCache, writeCache } from "@/data/cache"
import { myThreadIds } from "@/data/chat"
import { emptyMe, loadMe, loadUnread, type MeData } from "@/data/me"
import { loadOnePro, loadPublic, mergePublic, proOfWork, type AppPro, type PublicData } from "@/data/public"
import { signOutPush, registerPushToken, watchPushLease } from "@/data/push"
import { blockUser, fileReport, loadServerBlocks, readLocalBlocks, unblockUser, writeLocalBlocks } from "@/data/safety"
import { backendConfigured, supabase } from "@/data/supabase"
import { hasAcceptedTerms, rememberTerms } from "@/data/terms"

WebBrowser.maybeCompleteAuthSession()

const CITY_KEY = "dep360_city"

type SignInResult = { ok: true; needsPhone: boolean } | { ok: false; error: string | null }

interface AppState {
  studioBookingOpen: boolean
  /** False until the stored session and city have been read. */
  ready: boolean
  configured: boolean
  session: Session | null
  uid: string | null
  data: PublicData | null
  /** True while `data` belongs to another city than the one chosen (a switch is loading). */
  stale: boolean
  dataError: string | null
  /** When the network failed and a saved copy is on screen: when that copy was saved. */
  offlineSince: number | null
  loading: boolean
  me: MeData
  /** The signed-in person's own freelancer profile, published or not. */
  myPro: AppPro | null
  mode: "customer" | "pro"
  /** Which city the customer browses; null is the whole country. */
  city: string | null
  setCity: (city: string | null) => void
  refresh: () => Promise<void>
  refreshMe: () => Promise<void>
  refreshUnread: () => void
  /** Load a freelancer outside the current city (from a link) into `data`. */
  ensurePro: (slugOrId: string) => Promise<void>
  ensureWork: (slugOrId: string) => Promise<void>
  signInWithGoogle: () => Promise<SignInResult>
  signInWithApple: () => Promise<SignInResult>
  /** Phone number or email, with a password (through the web's /api/auth). */
  signInWithPassword: (identifier: string, password: string) => Promise<SignInResult>
  signUpWithPassword: (identifier: string, password: string, fullName: string) => Promise<SignInResult>
  signOut: () => Promise<void>
  switchMode: (mode: "customer" | "pro") => Promise<void>
  /** Optimistic updates after a write succeeded. */
  patchMe: (fn: (me: MeData) => MeData) => void
  /** Road distance from the customer's default address, else from where the phone is; null when neither is known. */
  distanceTo: (pro: Pick<AppPro, "city" | "district">) => number | null
  /** Whether distances can be worked out: a saved address, or the phone's position. */
  located: boolean
  /** The customer said no to sharing their position and has no saved address. */
  locationDenied: boolean
  /** Asks the system the first time. The position stays on the phone. */
  askLocation: () => Promise<void>
  /** Account ids this person blocked: hidden everywhere on this phone. */
  blocked: ReadonlySet<string>
  block: (accountId: string) => Promise<{ ok: boolean; message: string }>
  unblock: (accountId: string) => Promise<void>
  /** null until read from the Keychain for the signed-in person. */
  termsAccepted: boolean | null
  acceptTerms: () => Promise<void>
}

const Ctx = React.createContext<AppState | null>(null)

export function useApp() {
  const ctx = React.useContext(Ctx)
  if (!ctx) throw new Error("useApp outside AppProvider")
  return ctx
}

const cityKey = (city: string | null) => city ?? "*"

async function needsPhone(uid: string) {
  const { data: account } = await supabase.from("accounts").select("phone").eq("id", uid).maybeSingle()
  return !(account as { phone?: string } | null)?.phone
}

/**
 * An account made with a phone number already owns that number (its auth
 * email is built from it), so it is never asked for it again: if the server
 * has not copied it to accounts.phone, set it here.
 */
async function afterPassword(identifier: string, res: AuthResult): Promise<SignInResult> {
  if (!res.ok) return { ok: false, error: res.error }
  let missing = await needsPhone(res.user.id)
  const typed = parseIdentifier(identifier)
  if (missing && typed.kind === "phone" && res.user.email?.toLowerCase() === phoneEmail(typed.phone)) {
    missing = !(await setMyPhone(typed.phone)).ok
  }
  return { ok: true, needsPhone: missing }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [studioBookingOpen, setStudioBookingOpen] = React.useState(false)
  React.useEffect(() => {
    if (!backendConfigured) return
    return watchStudioBookingSetting({
      read: async () => {
        const { data, error } = await supabase.from("platform_settings").select("studio_booking_open").eq("id", true).single()
        return !error && data && typeof data.studio_booking_open === "boolean" ? data.studio_booking_open : null
      },
      onChange: setStudioBookingOpen,
      isActive: () => NativeAppState.currentState === "active",
      subscribeFocus: (sync) => {
        const listener = NativeAppState.addEventListener("change", (state) => { if (state === "active") sync() })
        return () => listener.remove()
      },
    })
  }, [])
  const [sessionReady, setSessionReady] = React.useState(!backendConfigured)
  const [cityReady, setCityReady] = React.useState(false)
  const [session, setSession] = React.useState<Session | null>(null)
  const [data, setData] = React.useState<PublicData | null>(null)
  const [dataFor, setDataFor] = React.useState<string | null>(null)
  const [dataError, setDataError] = React.useState<string | null>(null)
  const [offlineSince, setOfflineSince] = React.useState<number | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [me, setMe] = React.useState<MeData>(emptyMe)
  const [city, setCityState] = React.useState<string | null>(null)
  const [blocked, setBlocked] = React.useState<ReadonlySet<string>>(new Set())
  const [termsAccepted, setTermsAccepted] = React.useState<boolean | null>(null)
  const [threadsVersion, setThreadsVersion] = React.useState(0)
  const uid = session?.user.id ?? null
  const email = session?.user.email ?? ""
  const ready = sessionReady && cityReady
  const currentUid = React.useRef<string | null>(null)
  const loadSeq = React.useRef(0)
  const meSeq = React.useRef(0)
  const loaded = React.useRef<{ key: string; savedAt: number } | null>(null)

  React.useEffect(() => {
    void purgeLegacyCache()
    SecureStore.getItemAsync(CITY_KEY)
      .then((v) => setCityState(v || null))
      .catch(() => {})
      .finally(() => setCityReady(true))
    if (!backendConfigured) return
    // INITIAL_SESSION already supplies the persisted session. A second
    // getSession() can race a sign-in and restore the old account.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      const next = s?.user.id ?? null
      if (currentUid.current !== next) {
        currentUid.current = next
        ++loadSeq.current
        ++meSeq.current
        loaded.current = null
        setMe(emptyMe)
        setBlocked(new Set())
        setTermsAccepted(null)
        setData(null)
        setDataFor(null)
        setOfflineSince(null)
        setDataError(null)
      }
      setSession(s)
      setSessionReady(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const setCity = React.useCallback((next: string | null) => {
    setCityState(next)
    void (next ? SecureStore.setItemAsync(CITY_KEY, next) : SecureStore.deleteItemAsync(CITY_KEY)).catch(() => {})
  }, [])

  const unread = React.useMemo(() => {
    if (!uid) return null
    return chatRefresh(() => loadUnread(uid), (counts) => {
      if (currentUid.current !== uid) return
      setMe((prev) => {
        const unreadNotifications = counts.unreadNotifications ?? prev.unreadNotifications
        const unreadMessages = counts.unreadMessages ?? prev.unreadMessages
        if (unreadMessages === prev.unreadMessages && unreadNotifications === prev.unreadNotifications) return prev
        return { ...prev, unreadNotifications, unreadMessages }
      })
    })
  }, [uid])
  React.useEffect(() => () => unread?.cancel(), [unread])
  const refreshUnread = React.useCallback(() => {
    if (uid === currentUid.current) unread?.schedule()
  }, [uid, unread])

  const refreshMe = React.useCallback(async () => {
    if (!uid || uid !== currentUid.current) return
    const seq = ++meSeq.current
    try {
      const patch = await loadMe(uid, email)
      if (seq === meSeq.current) setMe((prev) => ({ ...prev, ...patch }))
    } catch {
      // Keep what we had; the next refresh tries again.
    }
  }, [uid, email])

  // Only the latest load may write, so a slow answer for the old city cannot
  // replace the new one.
  const refresh = React.useCallback(async () => {
    if (!backendConfigured || uid !== currentUid.current) return
    const seq = ++loadSeq.current
    const key = cityKey(city)
    setLoading(true)
    void refreshMe()
    refreshUnread()
    try {
      const { data: pub, cache } = await loadPublic(uid, city)
      if (seq !== loadSeq.current) return
      loaded.current = { key, savedAt: Date.now() }
      setData(pub)
      setDataFor(key)
      setDataError(null)
      setOfflineSince(null)
      void writeCache(city, cache)
    } catch (e) {
      if (seq !== loadSeq.current) return
      // The public disk copy omits the owner's unpublished portfolio. A
      // failed pull-to-refresh should leave their current Studio intact.
      if (loaded.current?.key === key) {
        setOfflineSince(loaded.current.savedAt)
        setDataError(null)
        return
      }
      const cached = await readCache(city)
      if (seq !== loadSeq.current) return
      if (cached) {
        loaded.current = { key, savedAt: cached.savedAt }
        setData(cached.data)
        setDataFor(key)
        setOfflineSince(cached.savedAt)
        setDataError(null)
      } else {
        setDataError(e instanceof Error ? e.message : "Không tải được dữ liệu.")
      }
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [uid, city, refreshMe, refreshUnread])

  // A saved copy paints the screen at once; the network replaces it.
  React.useEffect(() => {
    if (!ready || !backendConfigured) return
    let live = true
    const key = cityKey(city)
    void readCache(city).then((cached) => {
      // Only while the network has not answered for this city yet.
      if (!live || !cached || uid !== currentUid.current || loaded.current?.key === key) return
      loaded.current = { key, savedAt: cached.savedAt }
      setData(cached.data)
      setDataFor(key)
      setOfflineSince(null)
      setDataError(null)
    })
    void refresh()
    return () => {
      live = false
    }
  }, [ready, refresh, city, uid])

  const ensurePro = React.useCallback(async (slugOrId: string) => {
    try {
      const extra = await loadOnePro(slugOrId)
      if (extra && uid === currentUid.current) setData((d) => (d ? mergePublic(d, extra) : extra))
    } catch {
      // The screen keeps saying it could not find them.
    }
  }, [uid])
  const ensureWork = React.useCallback(
    async (slugOrId: string) => {
      const proId = await proOfWork(slugOrId).catch(() => null)
      if (proId) await ensurePro(proId)
    },
    [ensurePro],
  )

  // Unread counts follow new messages in the caller's own threads (filtered on
  // the server, not every message in the database) and their notifications.
  React.useEffect(() => {
    if (!uid) return
    let live = true
    let channel: ReturnType<typeof supabase.channel> | null = null
    void myThreadIds(uid).then((ids) => {
      if (!live) return
      channel = supabase.channel(`me:${uid}:${threadsVersion}`)
      for (let i = 0; i < ids.length; i += 100) {
        const part = ids.slice(i, i + 100)
        channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `thread_id=in.(${part.join(",")})` }, refreshUnread)
      }
      // A new conversation: listen to it too.
      const bump = () => {
        refreshUnread()
        setThreadsVersion((v) => v + 1)
      }
      channel
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "threads", filter: `customer_id=eq.${uid}` }, bump)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "threads", filter: `pro_id=eq.${uid}` }, bump)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `account_id=eq.${uid}` }, refreshUnread)
        .subscribe()
    })
    return () => {
      live = false
      if (channel) void supabase.removeChannel(channel)
    }
  }, [uid, refreshUnread, threadsVersion])

  // Per person: blocks, terms, and this phone's push token.
  React.useEffect(() => {
    if (!uid) {
      setBlocked(new Set())
      setTermsAccepted(null)
      return
    }
    let live = true
    void Promise.all([readLocalBlocks(uid), loadServerBlocks(uid)]).then(([local, server]) => {
      if (live && uid === currentUid.current) setBlocked(new Set([...local, ...server]))
    })
    void hasAcceptedTerms(uid).then((v) => live && uid === currentUid.current && setTermsAccepted(v))
    void registerPushToken(uid)
    const stopPushLease = watchPushLease(uid)
    return () => {
      stopPushLease()
      live = false
    }
  }, [uid])

  const acceptTerms = React.useCallback(async () => {
    if (!uid || uid !== currentUid.current) return
    setTermsAccepted(true)
    await rememberTerms(uid)
  }, [uid])

  const block = React.useCallback(
    async (accountId: string) => {
      if (!uid || uid !== currentUid.current) return { ok: false, message: "Cần đăng nhập." }
      // A new block also reaches the admin queue as a report (App Store 1.2).
      if (!blocked.has(accountId)) {
        void fileReport(uid, {
          reason: "Người dùng chặn tài khoản này",
          detail: "Tự động gửi khi người dùng bấm Chặn. Xem nội dung và tin nhắn của tài khoản bị chặn, xử lý trong 24 giờ.",
          targetAccountId: accountId,
        })
      }
      const next = new Set(blocked)
      next.add(accountId)
      setBlocked(next)
      await writeLocalBlocks(uid, [...next])
      if (uid !== currentUid.current) return { ok: false, message: "Tài khoản đã thay đổi." }
      const res = await blockUser(accountId)
      if (res.ok) return { ok: true, message: "Đã chặn. Bạn sẽ không thấy người này nữa, và 360đẹp đã được báo để xem xét trong 24 giờ." }
      // TODO(db): until block_user exists the block lives on this phone only.
      return {
        ok: true,
        message: res.missing ? "Đã ẩn người này trên máy bạn. Chặn trên tài khoản sẽ có khi máy chủ cập nhật." : "Đã ẩn người này trên máy bạn.",
      }
    },
    [uid, blocked],
  )

  const unblock = React.useCallback(
    async (accountId: string) => {
      if (!uid || uid !== currentUid.current) return
      const next = new Set(blocked)
      next.delete(accountId)
      setBlocked(next)
      await writeLocalBlocks(uid, [...next])
      if (uid === currentUid.current) await unblockUser(accountId)
    },
    [uid, blocked],
  )

  const signInWithGoogle = React.useCallback(async (): Promise<SignInResult> => {
    if (!backendConfigured) return { ok: false, error: "App chưa được cấu hình máy chủ." }
    // Must be listed under Supabase Auth > Redirect URLs (dep360://auth/callback is).
    const redirectTo = makeRedirectUri({ scheme: "dep360", path: "auth/callback" })
    const { data: oauth, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
    })
    if (error || !oauth.url) return { ok: false, error: "Đăng nhập Google chưa khả dụng. Thử lại sau nhé." }
    const result = await WebBrowser.openAuthSessionAsync(oauth.url, redirectTo)
    if (result.type !== "success") return { ok: false, error: null }
    const url = new URL(result.url)
    const code = url.searchParams.get("code")
    if (!code) return { ok: false, error: "Chưa đăng nhập được bằng Google. Thử lại nhé." }
    const { data: exchanged, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)
    if (exchangeError || !exchanged.user) return { ok: false, error: "Chưa đăng nhập được bằng Google. Thử lại nhé." }
    return { ok: true, needsPhone: await needsPhone(exchanged.user.id) }
  }, [])

  /**
   * Sign in with Apple, required by App Store 4.8 next to Google. The native
   * sheet returns an identity token signed by Apple; Supabase checks it
   * against the hashed nonce. The Apple provider has to be switched on in
   * Supabase Auth by the owner (see README); until then this says so.
   */
  const signInWithApple = React.useCallback(async (): Promise<SignInResult> => {
    if (!backendConfigured) return { ok: false, error: "App chưa được cấu hình máy chủ." }
    const rawNonce = Crypto.randomUUID()
    const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce)
    let credential: AppleAuthentication.AppleAuthenticationCredential
    try {
      credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: hashedNonce,
      })
    } catch (e) {
      if ((e as { code?: string }).code === "ERR_REQUEST_CANCELED") return { ok: false, error: null }
      return { ok: false, error: "Chưa mở được Đăng nhập với Apple. Thử lại nhé." }
    }
    if (!credential.identityToken) return { ok: false, error: "Apple chưa trả về thông tin đăng nhập. Thử lại nhé." }
    const { data: signedIn, error } = await supabase.auth.signInWithIdToken({ provider: "apple", token: credential.identityToken, nonce: rawNonce })
    if (error || !signedIn.user) {
      const off = /provider.*(not enabled|disabled)|unsupported provider|not.*configured/i.test(error?.message ?? "")
      return {
        ok: false,
        error: off ? "Đăng nhập với Apple chưa được bật trên máy chủ. Bạn dùng Google hoặc mật khẩu trong lúc chờ nhé." : "Chưa đăng nhập được với Apple. Thử lại nhé.",
      }
    }
    // Apple gives the name only on the very first sign-in: keep it if the account has none.
    const name = [credential.fullName?.familyName, credential.fullName?.middleName, credential.fullName?.givenName].filter(Boolean).join(" ").trim()
    if (name) {
      const { data: account } = await supabase.from("accounts").select("full_name").eq("id", signedIn.user.id).maybeSingle()
      if (!(account as { full_name?: string } | null)?.full_name) {
        await supabase.from("accounts").update({ full_name: name }).eq("id", signedIn.user.id)
      }
    }
    return { ok: true, needsPhone: await needsPhone(signedIn.user.id) }
  }, [])

  const signInWithPassword = React.useCallback(
    async (identifier: string, password: string) => afterPassword(identifier, await passwordSignIn(identifier, password)),
    [],
  )
  const signUpWithPassword = React.useCallback(
    async (identifier: string, password: string, fullName: string) => afterPassword(identifier, await passwordSignUp(identifier, password, fullName)),
    [],
  )

  const signOut = React.useCallback(async () => {
    await signOutPush()
  }, [])

  const myPro = React.useMemo(() => (uid ? (data?.pros.find((p) => p.uuid === uid) ?? null) : null), [uid, data])
  const mode: "customer" | "pro" = me.account?.activeRole === "pro" && myPro ? "pro" : "customer"

  const switchMode = React.useCallback(
    async (next: "customer" | "pro") => {
      if (!uid) return
      await writeRole(uid, next)
      if (currentUid.current !== uid) return
      setMe((m) => (m.account ? { ...m, account: { ...m.account, activeRole: next } } : m))
    },
    [uid],
  )

  const home = me.addresses.find((a) => a.isDefault) ?? me.addresses[0] ?? null
  const [here, setHere] = React.useState<LatLng | null>(null)
  const [locationDenied, setLocationDenied] = React.useState(false)
  // Someone who already said yes is read without a tap, but only from the last
  // known position: asking for a fresh one can raise Android's accuracy dialog.
  const needsHere = !home
  React.useEffect(() => {
    if (!needsHere) return
    void Location.getForegroundPermissionsAsync()
      .then(async (p) => {
        if (!p.granted) {
          if (!p.canAskAgain) setLocationDenied(true)
          return
        }
        const at = await Location.getLastKnownPositionAsync()
        if (at) setHere([at.coords.latitude, at.coords.longitude])
      })
      .catch(() => {})
  }, [needsHere])
  const askLocation = React.useCallback(async () => {
    try {
      const p = await Location.requestForegroundPermissionsAsync()
      setLocationDenied(!p.granted)
      if (!p.granted) return
      const at = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }))
      setHere([at.coords.latitude, at.coords.longitude])
    } catch {
      setLocationDenied(true)
    }
  }, [])
  const distanceTo = React.useCallback(
    (pro: Pick<AppPro, "city" | "district">) => {
      if (home) return travelDistanceKm(home.city, home.district, pro.city, pro.district)
      return here ? distanceFromPointKm(here, pro.city, pro.district) : null
    },
    [home, here],
  )

  const value: AppState = {
    studioBookingOpen,
    ready,
    configured: backendConfigured,
    session,
    uid,
    data,
    stale: Boolean(data) && dataFor !== cityKey(city),
    dataError,
    offlineSince,
    loading,
    me,
    myPro,
    mode,
    city,
    setCity,
    refresh,
    refreshMe,
    refreshUnread,
    ensurePro,
    ensureWork,
    signInWithGoogle,
    signInWithApple,
    signInWithPassword,
    signUpWithPassword,
    signOut,
    switchMode,
    patchMe: (fn) => { if (currentUid.current === uid) setMe(fn) },
    distanceTo,
    located: Boolean(home || here),
    locationDenied: !home && !here && locationDenied,
    askLocation,
    blocked,
    block,
    unblock,
    termsAccepted,
    acceptTerms,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/**
 * Resolve a URL slug or database id to a freelancer. Someone outside the
 * loaded city (a link, a chat, a quote) is fetched on demand.
 */
export function useProLookup(id: string | undefined) {
  const { data, ensurePro } = useApp()
  const pro = React.useMemo(() => data?.pros.find((p) => p.id === id || p.uuid === id) ?? null, [data, id])
  const [looked, setLooked] = React.useState<{ id: string; done: boolean } | null>(null)
  React.useEffect(() => {
    if (!id || pro || !data || looked?.id === id) return
    setLooked({ id, done: false })
    void ensurePro(id).finally(() => setLooked({ id, done: true }))
  }, [id, pro, data, looked, ensurePro])
  const searching = !pro && (!data || looked?.id !== id || !looked?.done)
  return { pro, searching }
}

export function usePro(id: string | undefined) {
  return useProLookup(id).pro
}
