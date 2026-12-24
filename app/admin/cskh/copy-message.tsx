"use client"

import * as React from "react"

/** Copies a ready message; the staff send it themselves from Zalo or SMS. */
export function CopyMessage({ text }: { text: string }) {
  const [state, setState] = React.useState<"idle" | "done" | "failed">("idle")
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="min-h-11 text-meta font-semibold text-accent-dark hover:underline"
        onClick={() => void navigator.clipboard.writeText(text).then(() => setState("done"), () => setState("failed"))}
      >
        {state === "done" ? "Đã chép tin nhắn" : "Chép tin nhắn mẫu"}
      </button>
      {state === "failed" && <span role="alert" className="select-all text-meta">{text}</span>}
    </span>
  )
}
