/** Strip owner-only rows before writing to a shared device. Even published
 * partners can see inactive services that other visitors cannot read. */
export function forSharedCache<
  P extends { id: string; uuid: string },
  W extends { id: string; proUuid: string },
  R extends { proId: string },
  S extends { proId: string; active: boolean },
  T,
>(data: { pros: P[]; works: W[]; reviews: R[]; services: S[]; stats: Record<string, T> }, privateOwnerId: string | null) {
  const owner = privateOwnerId ? data.pros.find((p) => p.uuid === privateOwnerId) : undefined
  const services = data.services.filter((s) => s.active && s.proId !== owner?.id)
  if (!owner) return services.length === data.services.length ? data : { ...data, services }
  const stats = { ...data.stats }
  const works = data.works.filter((work) => {
    if (work.proUuid !== privateOwnerId) return true
    delete stats[work.id]
    return false
  })
  return {
    pros: data.pros.filter((p) => p.uuid !== privateOwnerId),
    works,
    reviews: data.reviews.filter((r) => r.proId !== owner.id),
    services,
    stats,
  }
}
