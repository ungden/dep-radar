import * as Crypto from "expo-crypto"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import { readPages, VIDEO_MAX_BYTES, VIDEO_MAX_MB, stripVideoLocationInPlace } from "@/shared"
import { messageFor, supabase, type Result } from "./supabase"

/**
 * Posting a work, the way lib/uploads.ts + saveWork() do it on the web.
 *
 * Every photo is redrawn and re-encoded as JPEG on the phone before it leaves:
 * that resizes it and drops the EXIF block, which on a phone photo carries the
 * GPS position where it was taken -- usually someone's home.
 */
const MAX_EDGE = 1600
const QUALITY = 0.85

export async function reencodePhoto(uri: string, width: number, height: number, maxEdge = MAX_EDGE): Promise<string> {
  const scale = Math.min(1, maxEdge / Math.max(width || maxEdge, height || maxEdge))
  const context = ImageManipulator.manipulate(uri)
  if (scale < 1) context.resize({ width: Math.round((width || maxEdge) * scale) })
  const image = await context.renderAsync()
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY })
  return saved.uri
}

export async function uploadPhoto(uid: string, jpegUri: string, bucket: "works" | "avatars" = "works"): Promise<string> {
  const body = await (await fetch(jpegUri)).arrayBuffer()
  // The first path segment is the owner: the storage policies check it.
  const path = `${uid}/${Crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(bucket).upload(path, body, {
    contentType: "image/jpeg",
    cacheControl: "31536000",
    upsert: false,
  })
  if (error) throw new Error("Tải ảnh lên không thành công, thử lại nhé.")
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

/** A profile photo is shown small: 600 px, as on the web. */
export async function uploadAvatar(uid: string, photo: { uri: string; width: number; height: number }): Promise<string> {
  return uploadPhoto(uid, await reencodePhoto(photo.uri, photo.width, photo.height, 600), "avatars")
}

/**
 * Clips go to their own `videos` bucket (200 MB, lib/video-meta.ts), with the place they were
 * filmed removed first: phones write GPS into MP4/MOV metadata, and the same
 * pure function the web uses (lib/video-meta.ts) neutralises those boxes in
 * place without re-encoding.
 */
export async function uploadVideo(uid: string, uri: string): Promise<string> {
  const raw = await (await fetch(uri)).arrayBuffer()
  if (raw.byteLength > VIDEO_MAX_BYTES) throw new Error(`Clip quá ${VIDEO_MAX_MB} MB. Quay lại ở 1080p (không dùng 4K) nhé.`)
  const { buffer } = stripVideoLocationInPlace(raw)
  const mov = uri.toLowerCase().endsWith(".mov")
  const path = `${uid}/${Crypto.randomUUID()}.${mov ? "mov" : "mp4"}`
  const { error } = await supabase.storage.from("videos").upload(path, buffer, {
    contentType: mov ? "video/quicktime" : "video/mp4",
    cacheControl: "31536000",
    upsert: false,
  })
  if (error) throw new Error("Máy chủ chưa nhận clip. Bạn đăng ảnh trước nhé.")
  return supabase.storage.from("videos").getPublicUrl(path).data.publicUrl
}

/** Whether the database has the columns for clips yet (being added in parallel). */
export async function worksSupportVideo(): Promise<boolean> {
  const { error } = await supabase.from("works").select("video_path").limit(1)
  return !error
}

async function uniqueWorkSlug(title: string): Promise<string> {
  const { data } = await supabase.rpc("slugify", { input: title })
  const base = (data as string | null) || "tac-pham"
  const { data: taken } = await supabase.from("works").select("slug").like("slug", `${base}%`)
  const used = new Set(((taken ?? []) as { slug: string }[]).map((w) => w.slug))
  if (!used.has(base)) return base
  for (let i = 2; i < 200; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`
  return `${base}-${Date.now().toString(36)}`
}

export async function saveWork(
  uid: string,
  input: { templateId: string; title: string; description: string; images: string[]; video?: string },
): Promise<Result<string>> {
  if (!input.images.length) return { ok: false, error: "Cần ít nhất một ảnh." }
  const slug = await uniqueWorkSlug(input.title)
  const row: Record<string, unknown> = {
    pro_id: uid,
    template_id: input.templateId,
    title: input.title.trim(),
    description: input.description.trim(),
    image_paths: input.images,
    slug,
  }
  if (input.video) row.video_path = input.video
  const { data, error } = await supabase.from("works").insert(row).select("id").single()
  if (error) return { ok: false, error: messageFor(error) }
  return { ok: true, data: (data as { id: string }).id }
}

/** One of the partner's own works, for managing them. */
export interface MyWork {
  id: string
  slug: string
  title: string
  templateId: string
  cover: string | null
  photos: number
}

export async function listMyWorks(uid: string): Promise<MyWork[]> {
  const { data, error } = await readPages(() => supabase
    .from("works")
    .select("id, slug, title, template_id, image_paths, created_at")
    .eq("pro_id", uid), ["-created_at", "id"])
  if (error) throw new Error("Không tải được tác phẩm. Kiểm tra kết nối rồi thử lại.")
  return ((data ?? []) as Record<string, any>[]).map((w) => ({
    id: w.id,
    slug: w.slug || w.id,
    title: w.title ?? "",
    templateId: w.template_id,
    cover: w.image_paths?.[0] ?? null,
    photos: w.image_paths?.length ?? 0,
  }))
}

/** Same as the web's deleteWork: own rows only, by the "pro removes own works" policy. */
export async function deleteWork(id: string): Promise<Result> {
  const { error } = await supabase.from("works").delete().eq("id", id)
  return error ? { ok: false, error: messageFor(error, "Chưa xoá được tác phẩm. Thử lại nhé.") } : { ok: true, data: undefined }
}
