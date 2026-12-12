import * as React from "react"
import { isSpa, providerLocationOpen, rankScore, verticalOf, type CategoryId, type VerticalFilter } from "@/shared"
import { fromPrice, type AppPro, type AppWork } from "@/data/public"
import { useApp } from "./app"

/** What the customer can browse right now: listed people in the chosen city. */
export function useBrowse() {
  const { data, city, me, distanceTo, blocked, studioBookingOpen } = useApp()
  return React.useMemo(() => {
    const pros = (data?.pros ?? []).filter((p) => providerLocationOpen(p, studioBookingOpen) && p.published && (!city || p.city === city) && !blocked.has(p.uuid))
    // Spas have their own list (app/spa); everything else here is about Artists.
    const artists = pros.filter((p) => !isSpa(p))
    const spas = pros.filter((p) => isSpa(p) && p.acceptingJobs)
    const proIds = new Set(pros.map((p) => p.id))
    const works = (data?.works ?? []).filter((w) => proIds.has(w.proId))
    const proById = new Map((data?.pros ?? []).map((p) => [p.id, p]))
    const services = data?.services ?? []
    const servicesByPro = new Map<string, typeof services>()
    for (const service of services) {
      const list = servicesByPro.get(service.proId)
      if (list) list.push(service)
      else servicesByPro.set(service.proId, [service])
    }

    const photosOf = new Map<string, string[]>()
    const photoCounts = new Map<string, number>()
    for (const w of works) {
      if (!w.images[0]) continue
      photoCounts.set(w.proId, (photoCounts.get(w.proId) ?? 0) + 1)
      const list = photosOf.get(w.proId) ?? []
      if (list.length < 3) list.push(w.images[0])
      photosOf.set(w.proId, list)
    }

    const workById = new Map((data?.works ?? []).filter((w) => !blocked.has(w.proUuid)).map((w) => [w.dbId, w]))
    const savedWorks = me.savedWorkIds.map((id) => workById.get(id)).filter((w): w is AppWork => Boolean(w))
    const following = new Set(me.followedProIds)
    const followedSlugs = new Set((data?.pros ?? []).filter((p) => following.has(p.uuid)).map((p) => p.id))

    const inVertical = (p: AppPro, v: VerticalFilter) => v === "all" || p.categories.some((c) => verticalOf(c) === v)
    const worksIn = (v: VerticalFilter) => (v === "all" ? works : works.filter((w) => verticalOf(w.category) === v))

    /**
     * People for the "near you" block: taking bookings, nearest first when we
     * know the customer's address, otherwise by the same trust score as /pros.
     */
    const peopleFor = (v: VerticalFilter) =>
      artists
        .filter((p) => p.acceptingJobs && inVertical(p, v))
        .map((p) => ({ pro: p, km: distanceTo(p) }))
        .sort((a, b) => {
          if (a.km !== null && b.km !== null && a.km !== b.km) return a.km - b.km
          return rankScore(b.pro) - rankScore(a.pro)
        })

    /** Spas here, nearest first when we know where the customer is. */
    const spasNear = spas
      .map((p) => ({ pro: p, km: distanceTo(p) }))
      .sort((a, b) => (a.km !== null && b.km !== null && a.km !== b.km ? a.km - b.km : rankScore(b.pro) - rankScore(a.pro)))

    return {
      pros,
      artists,
      spas: spasNear,
      works,
      proById,
      services,
      servicesByPro,
      photosOf,
      photoCounts,
      savedWorks,
      savedCategories: savedWorks.map((w) => w.category),
      followedSlugs,
      inVertical,
      worksIn,
      peopleFor,
      priceOf: (proId: string, templateId?: string) => fromPrice(servicesByPro.get(proId) ?? [], proId, templateId, studioBookingOpen || isSpa(proById.get(proId))),
      /** A real photo for a category, for bubbles and occasion cards. */
      photoFor: (category: CategoryId): string | undefined =>
        works.find((w) => w.category === category && w.images[0])?.images[0],
    }
  }, [data, city, me.savedWorkIds, me.followedProIds, distanceTo, blocked, studioBookingOpen])
}

export type Browse = ReturnType<typeof useBrowse>
export type { AppWork }
