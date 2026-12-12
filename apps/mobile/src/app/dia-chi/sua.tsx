import * as React from "react"
import { Stack, router, useLocalSearchParams } from "expo-router"
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Switch, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { CITIES, districtsOf } from "@/shared"
import { WardPicker } from "@/components/ward-picker"
import { deleteAddress, saveAddress } from "@/data/addresses"
import { useApp } from "@/state/app"
import { useKeyboardVisible } from "@/state/keyboard"
import { colors, fonts, gutter, radius, hairline } from "@/theme"
import { Button, IconButton } from "@/ui/button"
import { Chip, ErrorNote } from "@/ui/bits"
import { haptic } from "@/ui/haptics"
import { Txt } from "@/ui/text"

const LABELS = ["Nhà", "Công ty", "Nhà bố mẹ"]

/** Add or edit one address. Opened from Tôi › Địa chỉ and from step 3 of booking (with the city and district already chosen). */
export default function EditAddress() {
  const { uid } = useApp()
  const { id } = useLocalSearchParams<{ id?: string }>()
  return <AddressForm key={`${uid}:${id}`} />
}

function AddressForm() {
  const params = useLocalSearchParams<{ id?: string; city?: string; district?: string }>()
  const app = useApp()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardVisible()
  const existing = app.me.addresses.find((a) => a.id === params.id) ?? null
  const firstCity = existing?.city ?? (CITIES.includes(params.city ?? "") ? params.city! : (app.city ?? CITIES[0]))
  const [label, setLabel] = React.useState(existing?.label ?? "Nhà")
  const [city, setCity] = React.useState(firstCity)
  const [district, setDistrict] = React.useState(existing?.district ?? (districtsOf(firstCity).includes(params.district ?? "") ? params.district! : ""))
  // The phone's own position when they used it: travel is measured from the door, not the ward's centre.
  const [point, setPoint] = React.useState<{ lat: number; lng: number } | null>(null)
  const [detail, setDetail] = React.useState(existing?.detail ?? "")
  const [note, setNote] = React.useState(existing?.note ?? "")
  const [isDefault, setIsDefault] = React.useState(existing ? existing.isDefault : app.me.addresses.length === 0)
  // A new address asks where; a name, a note and "default" are there if wanted.
  const [more, setMore] = React.useState(Boolean(existing))
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // A quận saved before the 2025 reform has to become a phường / xã before it is saved again.
  const valid = Boolean(city && districtsOf(city).includes(district) && detail.trim().length >= 3)

  // An address edited in the same ward keeps the point it had (a pin from before).
  const keptPoint =
    existing && existing.city === city && existing.district === district && existing.lat != null && existing.lng != null ? { lat: existing.lat, lng: existing.lng } : null

  const save = async () => {
    setBusy(true)
    setError(null)
    const res = await saveAddress(app.uid, { id: existing?.id, label, city, district, detail, note, isDefault, ...(point ?? keptPoint) })
    setBusy(false)
    if (!res.ok) {
      haptic.error()
      return setError(res.error)
    }
    haptic.success()
    await app.refreshMe()
    router.back()
  }

  const remove = () =>
    existing &&
    Alert.alert("Xoá địa chỉ này?", undefined, [
      { text: "Thôi", style: "cancel" },
      {
        text: "Xoá",
        style: "destructive",
        onPress: async () => {
          const res = await deleteAddress(existing.id)
          if (!res.ok) return setError(res.error)
          await app.refreshMe()
          router.back()
        },
      },
    ])

  const input = { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: 14, fontFamily: fonts[400], fontSize: 17, color: colors.ink } as const

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.canvas }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? 56 : 0}>
      <Stack.Screen
        options={{
          title: existing ? "Sửa địa chỉ" : "Thêm địa chỉ",
          headerRight: () => <IconButton name="close" label="Đóng" onPress={() => router.back()} />,
        }}
      />
      <ScrollView contentContainerStyle={{ padding: gutter, gap: 20 }} keyboardShouldPersistTaps="handled">
        <Group title="Thành phố">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {CITIES.map((c) => (
              <Chip
                key={c}
                label={c}
                selected={city === c}
                onPress={() => {
                  setCity(c)
                  if (!districtsOf(c).includes(district)) setDistrict("")
                  setPoint(null)
                }}
              />
            ))}
          </View>
        </Group>
        <Group title="Phường / xã">
          <WardPicker
            city={city}
            value={district}
            locate
            onChange={(choice) => {
              setCity(choice.city)
              setDistrict(choice.district)
              setPoint(choice.point ?? null)
            }}
          />
          {point ? (
            <Txt v="meta" color={colors.inkSoft}>
              Đã ghim vị trí hiện tại của bạn: khoảng cách tính từ đúng chỗ này.
            </Txt>
          ) : null}
        </Group>
        <Group title="Số nhà, tên đường">
          <TextInput
            value={detail}
            onChangeText={setDetail}
            maxLength={200}
            placeholder="12 ngõ 45 Nguyễn Chí Thanh"
            placeholderTextColor={colors.muted}
            autoComplete="street-address"
            textContentType="streetAddressLine1"
            style={[input, { height: 48 }]}
            accessibilityLabel="Số nhà, tên đường"
          />
        </Group>
        {more ? (
          <>
        <Group title="Tên gọi">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {LABELS.map((l) => (
              <Chip key={l} label={l} selected={label === l} onPress={() => setLabel(l)} />
            ))}
          </View>
          <TextInput value={label} onChangeText={setLabel} selectTextOnFocus maxLength={40} placeholder="Nhà" placeholderTextColor={colors.muted} style={[input, { height: 48 }]} accessibilityLabel="Tên gọi địa chỉ" />
        </Group>
        <Group title="Ghi chú cho Artist">
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={200}
            multiline
            placeholder="Toà nhà, tầng, cổng, chỗ gửi xe…"
            placeholderTextColor={colors.muted}
            style={[input, { minHeight: 72, paddingTop: 12, textAlignVertical: "top" }]}
            accessibilityLabel="Ghi chú địa chỉ"
          />
        </Group>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: radius.md, padding: 14 }}>
          <View style={{ flex: 1 }}>
            <Txt w={700}>Địa chỉ mặc định</Txt>
            <Txt v="meta" color={colors.inkSoft}>
              Dùng để tính khoảng cách và chọn sẵn khi đặt lịch.
            </Txt>
          </View>
          <Switch value={isDefault} onValueChange={setIsDefault} trackColor={{ true: colors.accent, false: colors.subtleStrong }} accessibilityLabel="Địa chỉ mặc định" />
        </View>
          </>
        ) : (
          <Button label="Thêm tên gọi, ghi chú cho Artist" variant="ghost" full onPress={() => setMore(true)} />
        )}
        {error ? <ErrorNote text={error} /> : null}
        {existing ? <Button label="Xoá địa chỉ" variant="danger" icon="trash" full onPress={remove} /> : null}
      </ScrollView>
      <View style={{ paddingHorizontal: gutter, paddingTop: 12, paddingBottom: keyboard ? 12 : Math.max(insets.bottom, 12), backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.line }}>
        <Button label="Lưu địa chỉ" full size="lg" disabled={!valid} busy={busy} onPress={() => void save()} />
      </View>
    </KeyboardAvoidingView>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Txt w={700}>{title}</Txt>
      {children}
    </View>
  )
}
