import * as React from "react"
import { FlashList, type FlashListRef } from "@shopify/flash-list"
import { Stack, router, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import * as Linking from "expo-linking"
import * as Location from "expo-location"
import * as WebBrowser from "expo-web-browser"
import { Alert, AppState, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { prependChat, refreshChat, type ChatPage, isSpa, CHAT_ASKS, LOCATION_DENIED, LOCATION_FAILED, chatState, directionsLink, distanceFromPointKm, locationConfirm, roundPoint, vnTime } from "@/shared"
import {
  CHAT_MAX_PHOTOS,
  customerHistory,
  listMessages,
  markThreadRead,
  messageFromRow,
  sendLocation,
  sendMessage,
  setOpenThread,
  subscribeThread,
  threadHeader,
  uploadChatPhoto,
  type ChatMessage,
  type ThreadHeader,
} from "@/data/chat"
import { formatDay, formatKm, localDate, localTime } from "@/data/format"
import { webLink } from "@/data/links"
import { reencodePhoto } from "@/data/works"
import { ChatNotice, CustomerNote, OffAppHint } from "@/components/conduct"
import { useSafetyMenu } from "@/components/safety"
import { useApp } from "@/state/app"
import { withArrivals } from "@/state/chat-history"
import { useKeyboardVisible } from "@/state/keyboard"
import { colors, fonts, gutter, radius, hairline } from "@/theme"
import { Button, IconButton } from "@/ui/button"
import { ErrorNote } from "@/ui/bits"
import { Icon } from "@/ui/icon"
import { Press } from "@/ui/press"
import { Txt } from "@/ui/text"

type Picked = { uri: string; width: number; height: number }

/**
 * One conversation. New messages arrive over Supabase Realtime; reading marks
 * them read via mark_thread_read_through. A chat exists only around a match: it opens
 * when the freelancer accepts the booking and closes when the job ends
 * (threads.chat_status). While it is not open, a note replaces the box.
 */
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { uid } = useApp()
  return <ConversationBody key={`${uid}:${id}`} id={id} />
}

function ConversationBody({ id }: { id: string }) {
  const app = useApp()
  const uid = app.uid
  const insets = useSafeAreaInsets()
  const list = React.useRef<FlashListRef<ChatMessage>>(null)
  const [{ messages, hasOlder }, setPage] = React.useState<ChatPage<ChatMessage>>({ messages: [], hasOlder: false })
  const [loadingOlder, setLoadingOlder] = React.useState(false)
  const [olderFailed, setOlderFailed] = React.useState(false)
  const [loaded, setLoaded] = React.useState(false)
  const [header, setHeader] = React.useState<ThreadHeader | null>(null)
  const [text, setText] = React.useState("")
  const [photos, setPhotos] = React.useState<Picked[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [sending, setSending] = React.useState(false)
  const [history, setHistory] = React.useState<{ withMe: number; overall: number } | null>(null)
  const input = React.useRef<TextInput>(null)
  const { refreshUnread } = app
  const [active, setActive] = React.useState(AppState.currentState === "active")
  const visible = React.useRef(false)
  const pending = React.useRef<ChatMessage[] | null>(null)
  const keyboard = useKeyboardVisible()
  const blocked = header ? app.blocked.has(header.otherId) : false
  const safety = useSafetyMenu(header ? { accountId: header.otherId, name: header.name, onBlocked: () => router.back() } : null)

  React.useEffect(() => {
    const listener = AppState.addEventListener("change", (s) => setActive(s === "active"))
    return () => listener.remove()
  }, [])

  const reloadHistory = React.useCallback(async () => {
    if (!uid || !visible.current) return
    const arrivals: ChatMessage[] = []
    pending.current = arrivals
    try {
      const history = await listMessages(id, uid)
      if (pending.current !== arrivals) return
      const latest = { ...history, messages: withArrivals(history.messages, arrivals) }
      setPage((prev) => refreshChat(prev, latest))
      setLoaded(true)
    } catch (e) {
      if (pending.current === arrivals) setError(e instanceof Error ? e.message : "Không tải được tin nhắn.")
    } finally {
      if (pending.current === arrivals) pending.current = null
    }
  }, [id, uid])

  // Stack screens remain mounted when covered. Only a visible chat may
  // acknowledge incoming messages or silence their notifications.
  useFocusEffect(
    React.useCallback(() => {
      if (!uid || !id || !active) return
      let live = true
      visible.current = true
      setOpenThread(id)
      void threadHeader(id, uid).then((h) => live && setHeader(h))
      void reloadHistory()
      const stop = subscribeThread(id, (row) => {
        if (!live) return
        void messageFromRow(row, uid).then((m) => {
          if (!live) return
          pending.current?.push(m)
          setPage((prev) => ({ ...prev, messages: withArrivals(prev.messages, [m]) }))
        })
      })
      return () => {
        live = false
        visible.current = false
        pending.current = null
        stop()
        setOpenThread(null)
      }
    }, [id, uid, active, reloadHistory]),
  )

  const loadOlder = async () => {
    if (!uid || !visible.current || !messages.length || loadingOlder) return
    setLoadingOlder(true)
    setOlderFailed(false)
    const before = messages[0]
    try {
      const page = await listMessages(id, uid, before)
      if (visible.current) setPage((prev) => prependChat(prev, before, page))
    } catch {
      setOlderFailed(true)
    } finally {
      setLoadingOlder(false)
    }
  }

  const latestId = messages[messages.length - 1]?.id
  const focused = useIsFocused()
  React.useEffect(() => {
    if (!focused || !active || !loaded || !latestId || !header || blocked) return
    void markThreadRead(id, latestId).then((result) => {
      if (result.ok && visible.current) refreshUnread()
    }).catch(() => { /* Retry on the next visit. */ })
  }, [id, latestId, focused, active, loaded, header, blocked, refreshUnread])

  React.useEffect(() => {
    if (!latestId) return
    const timer = setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50)
    return () => clearTimeout(timer)
  }, [latestId])

  // A server without chat_status yet: leave the box open, send_message decides.
  const state = header?.chatStatus ? chatState(header.chatStatus) : { open: true, note: undefined }

  // Only the partner of this thread is told who the customer is, while the chat is open.
  const askHistory = Boolean(header?.iAmPro && header.chatStatus === "open")
  React.useEffect(() => {
    if (!askHistory || !id) return
    let live = true
    void customerHistory(id).then((h) => live && setHistory(h))
    return () => {
      live = false
    }
  }, [askHistory, id])
  const write = (words: string) => {
    setText(words)
    input.current?.focus()
  }
  const gotLocation = messages.some((m) => !m.mine && m.point)
  const pro = app.myPro
  const kmOf = (point: { lat: number; lng: number }) => (header?.iAmPro && pro ? distanceFromPointKm([point.lat, point.lng], pro.city, pro.district) : null)

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: CHAT_MAX_PHOTOS - photos.length,
      quality: 1,
      exif: false,
    })
    if (!res.canceled) setPhotos((p) => [...p, ...res.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }))].slice(0, CHAT_MAX_PHOTOS))
  }

  const send = async () => {
    const body = text.trim()
    if ((!body && !photos.length) || sending || !uid) return
    setSending(true)
    setError(null)
    try {
      // Re-encoded first: a JPEG under 5 MB without its EXIF block (and GPS position).
      const paths: string[] = []
      for (const p of photos) paths.push(await uploadChatPhoto(uid, await reencodePhoto(p.uri, p.width, p.height)))
      const res = await sendMessage(id, body, paths)
      if (!res.ok) {
        setError(res.error)
        // The conversation may have closed meanwhile.
        void threadHeader(id, uid).then(setHeader)
        return
      }
      setText("")
      setPhotos([])
      // Realtime delivers our own message too; reload in case it is late.
      void reloadHistory()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không gửi được tin nhắn.")
    } finally {
      setSending(false)
    }
  }

  // Nothing is read before the tap and the yes; the system asks for permission the first time.
  const shareLocation = () => {
    if (!uid || sending || !header) return
    Alert.alert("Gửi vị trí hiện tại?", locationConfirm(header.name), [
      { text: "Huỷ", style: "cancel" },
      {
        text: "Gửi vị trí",
        onPress: async () => {
          setSending(true)
          setError(null)
          try {
            const permission = await Location.requestForegroundPermissionsAsync()
            if (!permission.granted) {
              setError(LOCATION_DENIED)
              return
            }
            const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
            const res = await sendLocation(id, here.coords.latitude, here.coords.longitude)
            if (!res.ok) {
              setError(res.error)
              void threadHeader(id, uid).then(setHeader)
              return
            }
            void reloadHistory()
          } catch {
            setError(LOCATION_FAILED)
          } finally {
            setSending(false)
          }
        },
      },
    ])
  }

  const support = () => void WebBrowser.openBrowserAsync(webLink("/tro-giup"))
  const bookAgain = () => {
    if (!header) return
    if (header.bookingId) router.push({ pathname: "/book/[proId]", params: header.templateId ? { proId: header.proId, template: header.templateId } : { proId: header.proId } })
    else if (header.proSlug) router.push({ pathname: "/pros/[id]", params: { id: header.proSlug } })
  }

  const barStyle = {
    paddingHorizontal: gutter,
    paddingTop: 10,
    paddingBottom: Math.max(insets.bottom, 12),
    gap: 8,
    backgroundColor: colors.surface,
    borderTopWidth: hairline,
    borderTopColor: colors.line,
  } as const

  let footer: React.ReactNode
  if (blocked) {
    footer = (
      <View style={barStyle}>
        <Txt color={colors.inkSoft} center>
          Bạn đã chặn {header?.name ?? "người này"}.
        </Txt>
        <Button label="Bỏ chặn" variant="secondary" full onPress={() => header && void app.unblock(header.otherId)} />
      </View>
    )
  } else if (header && !state.open) {
    const closed = header.chatStatus === "closed"
    footer = (
      <View style={barStyle}>
        <Txt color={colors.inkSoft} center>
          {state.note}
        </Txt>
        {closed && header.closesAt ? (
          <Txt v="meta" color={colors.muted} center>
            Đã đóng lúc {vnTime(new Date(header.closesAt))}
          </Txt>
        ) : null}
        {closed ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            {!header.iAmPro && (header.bookingId || header.proSlug) ? <Button label="Đặt lại" icon="calendar" full style={{ flex: 1 }} onPress={bookAgain} /> : null}
            <Button label="Liên hệ hỗ trợ" variant="secondary" full style={{ flex: 1 }} onPress={support} />
          </View>
        ) : header.bookingId ? (
          <Button label="Xem lịch hẹn" variant="secondary" full onPress={() => router.push({ pathname: "/bookings/[id]", params: { id: header.bookingId! } })} />
        ) : null}
      </View>
    )
  } else {
    footer = (
      <View style={{ backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.line }}>
        <OffAppHint text={text} />
        {photos.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: gutter, paddingTop: 10 }}>
            {photos.map((p, i) => (
              <Press key={p.uri} onPress={() => setPhotos((x) => x.filter((_, j) => j !== i))} accessibilityLabel={`Bỏ ảnh ${i + 1}`}>
                <Image source={{ uri: p.uri }} style={{ width: 64, height: 80, borderRadius: radius.sm }} contentFit="cover" />
                <View style={{ position: "absolute", top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" }}>
                  <Icon name="close" size={11} />
                </View>
              </Press>
            ))}
          </ScrollView>
        ) : null}
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 8,
            paddingHorizontal: gutter,
            paddingTop: 8,
            // No home-indicator gap while the keyboard is up.
            paddingBottom: keyboard ? 8 : Math.max(insets.bottom, 10),
          }}
        >
          <Press
            onPress={() => void pick()}
            disabled={photos.length >= CHAT_MAX_PHOTOS || sending}
            accessibilityLabel="Gửi ảnh"
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="photos" size={22} color={photos.length >= CHAT_MAX_PHOTOS ? colors.subtleStrong : colors.inkSoft} />
          </Press>
          <Press
            onPress={shareLocation}
            disabled={sending}
            accessibilityLabel="Gửi vị trí"
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", marginLeft: -8 }}
          >
            <Icon name="pin" size={22} color={colors.inkSoft} />
          </Press>
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder="Nhắn tin"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={2000}
            style={{ flex: 1, maxHeight: 120, minHeight: 44, backgroundColor: colors.subtle, borderRadius: 22, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontFamily: fonts[400], fontSize: 17, color: colors.ink }}
            accessibilityLabel="Nội dung tin nhắn"
          />
          <Press
            onPress={() => void send()}
            disabled={(!text.trim() && !photos.length) || sending}
            accessibilityLabel="Gửi"
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", opacity: sending ? 0.6 : 1 }}
          >
            <Icon name="send" size={20} color={colors.surface} />
          </Press>
        </View>
      </View>
    )
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.canvas }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={insets.top + 44}>
      <Stack.Screen
        options={{
          title: header?.name ?? "",
          headerRight: () =>
            header ? (
              <View style={{ flexDirection: "row" }}>
                {header.bookingId ? (
                  <IconButton name="calendar" label="Xem lịch hẹn" onPress={() => router.push({ pathname: "/bookings/[id]", params: { id: header.bookingId! } })} />
                ) : !header.iAmPro && header.proSlug ? (
                  <IconButton name="person" label="Xem hồ sơ" onPress={() => router.push({ pathname: "/pros/[id]", params: { id: header.proSlug } })} />
                ) : null}
                <IconButton name="more" label="Báo cáo hoặc chặn" onPress={safety.open} />
              </View>
            ) : null,
        }}
      />
      {safety.element}
      <FlashList
        ref={list}
        data={blocked ? [] : messages}
        keyExtractor={(m) => m.id}
        keyboardDismissMode="interactive"
        contentContainerStyle={{ padding: gutter }}
        // Open until the first message; one tap away after that.
        ListHeaderComponent={
          blocked || !loaded ? null : (
            <>
              {askHistory && history ? (
                <CustomerNote
                  history={history}
                  spa={isSpa(pro)}
                  onAskLocation={gotLocation || isSpa(pro) ? undefined : () => write(CHAT_ASKS.location)}
                  onConfirm={header?.startsAt ? () => write(CHAT_ASKS.confirm(vnTime(new Date(header.startsAt!)))) : undefined}
                />
              ) : null}
              <ChatNotice defaultOpen={messages.length === 0} />
              {hasOlder ? (
                <Button variant="secondary" disabled={loadingOlder} onPress={loadOlder}
                  label={loadingOlder ? "Đang tải…" : olderFailed ? "Thử tải lại tin nhắn cũ" : "Xem tin nhắn cũ hơn"} />
              ) : null}
            </>
          )
        }
        renderItem={({ item, index }) => {
          const day = localDate(item.createdAt)
          const newDay = index === 0 || localDate(messages[index - 1].createdAt) !== day
          return (
            <View>
              {newDay ? (
                <Txt v="meta" color={colors.muted} center style={{ paddingVertical: 10 }}>
                  {formatDay(day)}
                </Txt>
              ) : null}
              <View style={{ alignItems: item.mine ? "flex-end" : "flex-start", paddingBottom: 6 }}>
                <View
                  style={{
                    maxWidth: "80%",
                    backgroundColor: item.mine ? colors.accent : colors.surface,
                    borderRadius: radius.lg,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    gap: 6,
                  }}
                >
                  {item.images.map((uri) => (
                    <Image key={uri} source={{ uri }} style={{ width: 200, height: 250, borderRadius: radius.sm, backgroundColor: colors.subtle }} contentFit="cover" />
                  ))}
                  {item.hasImages && !item.images.length ? (
                    <Txt v="meta" color={item.mine ? colors.subtleStrong : colors.muted}>
                      Không tải được ảnh.
                    </Txt>
                  ) : null}
                  {item.point ? (
                    <LocationCard point={item.point} mine={item.mine} km={item.mine ? null : kmOf(item.point)} />
                  ) : item.body ? (
                    <Txt color={item.mine ? colors.surface : colors.ink}>{item.body}</Txt>
                  ) : null}
                  <Txt v="meta" color={item.mine ? colors.subtleStrong : colors.muted} style={{ alignSelf: "flex-end" }}>
                    {localTime(item.createdAt)}
                  </Txt>
                </View>
              </View>
            </View>
          )
        }}
        ListEmptyComponent={
          <Txt color={colors.inkSoft} center style={{ paddingTop: 40 }}>
            {blocked ? "Tin nhắn đã ẩn vì bạn đã chặn người này." : header && loaded && state.open ? `Bắt đầu trò chuyện với ${header.name}.` : ""}
          </Txt>
        }
      />
      {error ? (
        <View style={{ paddingHorizontal: gutter, paddingBottom: 8 }}>
          <ErrorNote text={error} />
        </View>
      ) : null}
      {footer}
    </KeyboardAvoidingView>
  )
}

/** Google Maps itself when the phone has it, else Google Maps in the browser. */
async function openInGoogleMaps(lat: number, lng: number) {
  const app = `comgooglemaps://?daddr=${roundPoint(lat)},${roundPoint(lng)}&directionsmode=driving`
  if (Platform.OS === "ios" && (await Linking.canOpenURL(app).catch(() => false))) return Linking.openURL(app)
  return Linking.openURL(directionsLink(lat, lng))
}

/** A sent location: where it is, and the way there in Google Maps. */
function LocationCard({ point, mine, km }: { point: { lat: number; lng: number }; mine: boolean; km: number | null }) {
  return (
    <View style={{ width: 220, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: mine ? "rgba(255,255,255,0.2)" : colors.accentSoft,
          }}
        >
          <Icon name="pin" size={20} color={mine ? colors.surface : colors.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt w={600} color={mine ? colors.surface : colors.ink}>
            {mine ? "Vị trí của bạn" : "Vị trí đã gửi"}
          </Txt>
          <Txt v="meta" color={mine ? colors.subtleStrong : colors.muted}>
            {km !== null ? `Cách bạn ${formatKm(km)}` : `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`}
          </Txt>
        </View>
      </View>
      <Press
        onPress={() => void openInGoogleMaps(point.lat, point.lng)}
        accessibilityRole="button"
        accessibilityLabel="Chỉ đường trên Google Maps"
        style={{
          minHeight: 40,
          borderRadius: 20,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          backgroundColor: mine ? colors.surface : colors.ink,
        }}
      >
        <Icon name="directions" size={16} color={mine ? colors.accent : colors.surface} />
        <Txt v="meta" w={600} color={mine ? colors.accent : colors.surface}>
          Chỉ đường trên Google Maps
        </Txt>
      </Press>
    </View>
  )
}
