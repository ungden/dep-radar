import { afterEach, describe, expect, it, vi } from "vitest"
import { uploadEvidenceVideo, uploadImage } from "@/lib/uploads"

const { upload, resumable } = vi.hoisted(() => ({
  upload: vi.fn().mockResolvedValue({ error: null }),
  resumable: vi.fn(),
}))
vi.mock("@/lib/supabase/client", () => ({
  supabaseBrowser: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "owner" } } }),
      getSession: async () => ({ data: { session: { access_token: "test" } } }),
    },
    storage: { from: () => ({ upload, getPublicUrl: (path: string) => ({ data: { publicUrl: "public/" + path } }) }) },
  }),
}))
vi.mock("tus-js-client", () => ({
  Upload: class {
    constructor(body: Blob, private options: { onSuccess: () => void }) { resumable(body, options) }
    start() { this.options.onSuccess() }
  },
}))

describe("media uploads", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("keeps long caching for public photos only and closes decoded bitmaps", async () => {
    const close = vi.fn()
    vi.stubGlobal("createImageBitmap", async () => ({ width: 40, height: 60, close }))
    const context = vi.fn().mockReturnValue({ drawImage: vi.fn() })
    vi.stubGlobal("document", { createElement: () => ({
      getContext: context, toBlob: (done: (value: Blob) => void) => done(new Blob()),
    }) })
    const image = new File([], "test.jpg", { type: "image/jpeg" })
    expect(await uploadImage("chat", image)).toMatch(/^owner\//)
    expect(await uploadImage("works", image)).toMatch(/^public\/owner\//)
    expect(upload.mock.calls.map((call) => call[2].cacheControl)).toEqual(["0", "31536000"])
    context.mockReturnValueOnce(null)
    await expect(uploadImage("avatars", image)).rejects.toThrow("không xử lý được ảnh")
    expect(close).toHaveBeenCalledTimes(3)
    expect(upload).toHaveBeenCalledTimes(2)
  })

  it("checks evidence duration without a poster or a copy of WebM, and releases the player", async () => {
    class Video extends EventTarget {
      duration = 10
      set src(_value: string) { this.dispatchEvent(new Event("loadedmetadata")) }
      removeAttribute = vi.fn()
      load = vi.fn()
    }
    const video = new Video()
    const create = vi.fn(() => video)
    vi.stubGlobal("document", { createElement: create })
    const revoke = vi.spyOn(URL, "revokeObjectURL")
    const file = new File(["abc"], "test.webm", { type: "video/webm" })
    expect(await uploadEvidenceVideo(file)).toMatch(/^owner\/.*\.webm$/)
    expect(resumable.mock.calls[0][0]).toBe(file)
    expect(resumable.mock.calls[0][1].metadata).toMatchObject({ bucketName: "evidence", cacheControl: "0" })
    video.duration = 120
    await expect(uploadEvidenceVideo(file)).rejects.toThrow("Clip dài tối đa")
    expect(resumable).toHaveBeenCalledOnce()
    expect(create.mock.calls).toEqual([["video"], ["video"]])
    expect(revoke).toHaveBeenCalledTimes(2)
    expect(video.load).toHaveBeenCalledTimes(2)
  })
})
