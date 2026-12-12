import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { customerHistory, listMessages, threadHeader } from "@/lib/api/chat"
import { Conversation } from "./conversation"

export const metadata: Metadata = {
  title: "Tin nhắn",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const header = await threadHeader(id)
  if (!header) notFound()

  const [messages, history] = await Promise.all([
    listMessages(id),
    header.iAmPro && header.chatStatus === "open" ? customerHistory(id) : null,
  ])

  return <Conversation key={id} threadId={id} header={header} initial={messages} history={history} />
}
