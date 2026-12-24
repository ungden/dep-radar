import * as React from "react"
import { useFocusEffect } from "expo-router"
import { rpc, supabase } from "@/data/supabase"
import { partnerProgress, type PartnerSetup, type PartnerStep } from "@/shared"
import { useApp } from "@/state/app"

/**
 * Where the partner profile's review stands (20260929100000): '' while
 * loading or on a database without the columns, else draft / pending /
 * approved / changes_requested / rejected. Re-read when the screen gains focus.
 */
export function usePartnerReview(uid: string | null) {
  const [review, setReview] = React.useState<{ uid: string; status: string; note: string } | null>(null)
  useFocusEffect(
    React.useCallback(() => {
      if (!uid) return
      let live = true
      void supabase
        .from("pros")
        .select("review_status, review_note")
        .eq("id", uid)
        .maybeSingle()
        .then(({ data }) => {
          if (live && data) setReview({ uid, status: String(data.review_status ?? ""), note: String(data.review_note ?? "") })
        })
      return () => {
        live = false
      }
    }, [uid]),
  )
  return review?.uid === uid ? review : null
}

/** The parts of the profile and which are done, for "Còn 2 bước nữa". Null while loading or offline. */
export function usePartnerSteps(): PartnerStep[] | null {
  const { studioBookingOpen } = useApp()
  const [steps, setSteps] = React.useState<PartnerStep[] | null>(null)
  useFocusEffect(
    React.useCallback(() => {
      let live = true
      void rpc<PartnerSetup>("partner_setup", {}).then((r) => {
        if (live && r.ok && r.data.profile) setSteps(partnerProgress(r.data, studioBookingOpen))
      })
      return () => {
        live = false
      }
    }, [studioBookingOpen]),
  )
  return steps
}
