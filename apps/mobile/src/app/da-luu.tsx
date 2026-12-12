import { FlashList } from "@shopify/flash-list"
import { router } from "expo-router"
import { View } from "react-native"
import { PostCard } from "@/components/cards"
import { useApp } from "@/state/app"
import { useBrowse } from "@/state/derived"
import { colors, gutter } from "@/theme"
import { EmptyState } from "@/ui/bits"

export default function Saved() {
  const app = useApp()
  const browse = useBrowse()

  return (
    <FlashList
      style={{ backgroundColor: colors.canvas }}
      data={browse.savedWorks}
      masonry
      numColumns={2}
      keyExtractor={(w) => w.id}
      contentContainerStyle={{ paddingHorizontal: gutter - 6, paddingTop: 12 }}
      extraData={app.me.savedWorkIds}
      renderItem={({ item }) => {
        const pro = browse.proById.get(item.proId)
        return (
          <View style={{ paddingHorizontal: 6 }}>
            <PostCard work={item} pro={pro} services={browse.servicesByPro.get(item.proId) ?? []} distanceKm={pro ? app.distanceTo(pro) : null} />
          </View>
        )
      }}
      ListEmptyComponent={
        <EmptyState title="Chưa lưu mẫu nào" text="Bấm trái tim trên ảnh để lưu mẫu bạn thích." action="Khám phá" onAction={() => router.navigate("/")} />
      }
    />
  )
}
