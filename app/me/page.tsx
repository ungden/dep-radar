"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeftRight,
  BriefcaseBusiness,
  ChevronRight,
  Bell,
  CircleHelp,
  Gift,
  Heart,
  ImagePlus,
  LogOut,
  Mail,
  MessageSquare,
  Settings,
  Wallet,
  MapPin,
  Megaphone,
  ShieldCheck,
  Ticket,
  UserRound,
  Users,
  Contact,
  Flag,
} from "lucide-react"
import { MobileLinks } from "@/components/mobile-links"
import { Avatar, ButtonLink, Card, Toggle } from "@/components/ui"
import { isPhoneEmail, maskEmail } from "@/lib/auth/identifier"
import { formatPhone } from "@/lib/auth/phone"
import { actions, useAct } from "@/lib/client-actions"
import { MODEL_SERVICES_OPEN } from "@/lib/launch"
import { getPro, useApp } from "@/lib/store"
import { formatPrice } from "@/lib/utils"

export default function MePage() {
  const router = useRouter()
  const state = useApp()
  const act = useAct()
  const { session } = state

  if (!session) {
    return (
      <div className="mx-auto max-w-2xl pt-6">
        <h1 className="text-[28px] font-bold tracking-tight">Tôi</h1>
        <Card className="mt-4 p-5 text-center">
          <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-subtle text-accent">
            <UserRound className="size-7" />
          </span>
          <p className="mt-3 font-semibold">Bạn chưa đăng nhập</p>
          <p className="mt-1 text-body text-ink-soft">Đăng nhập để đặt lịch, lưu mẫu và đăng yêu cầu.</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <ButtonLink href="/login">Đăng nhập</ButtonLink>
            <ButtonLink href="/login?tao=1" variant="outline">
              Tạo tài khoản
            </ButtonLink>
          </div>
        </Card>
        {/* Signed out, only what works signed out; the rest asks to sign in anyway. */}
        {MODEL_SERVICES_OPEN && <Menu items={[CASTING_ITEM]} />}
        <MobileLinks className="mt-6" />
      </div>
    )
  }

  const isPro = session.role === "pro"
  const pro = session.proId ? getPro(state, session.proId) : null
  // Only jobs this freelancer actually completed, from their own bookings.
  const earnings = state.bookings
    .filter((b) => !b.mine && b.proId === session.proId && b.status === "completed")
    .reduce((sum, b) => sum + b.quote.payout, 0)

  return (
    <div className="mx-auto max-w-2xl pt-4 md:pt-8">
      <div className="flex h-12 items-center justify-between">
        <h1 className="text-[28px] font-bold tracking-tight">Tôi</h1>
      </div>

      <Link href={isPro && pro ? `/pros/${pro.id}` : "/me"} className="mt-3 flex items-center gap-4">
        <Avatar name={session.name} tone={pro?.tone} src={pro?.avatar} size={64} />
        <div className="flex-1">
          <p className="text-lg font-semibold">{session.name}</p>
          <p className="text-body text-muted">
            {isPro ? `${pro?.title} · Xem hồ sơ công khai` : formatPhone(session.phone)}
          </p>
        </div>
        {isPro && <ChevronRight className="size-5 text-muted" />}
      </Link>

      {/* Two modes only for an account that is already a partner; a customer sees a customer app. */}
      {session.proId && (
        <Card className="mt-5 flex items-center gap-3 p-4">
          <span className="flex size-10 items-center justify-center rounded-full bg-subtle text-accent">
            <ArrowLeftRight className="size-5" />
          </span>
          <div className="flex-1">
            <p className="text-body font-bold">{isPro ? "Đang ở chế độ đối tác" : "Đang ở chế độ đặt lịch"}</p>
            <p className="text-label text-muted">{isPro ? "Chuyển sang để đặt lịch cho bản thân" : "Chuyển sang chế độ đối tác"}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await actions.switchRole(isPro ? "customer" : "pro")
              router.push(isPro ? "/" : "/studio")
            }}
            className="h-10 rounded-full bg-accent px-4 text-meta font-semibold text-white hover:bg-accent-dark"
          >
            Chuyển
          </button>
        </Card>
      )}

      {/* A number-only account cannot recover a forgotten password until it has a confirmed email. */}
      {session.login && isPhoneEmail(session.login.email) && (
        <Link href="/me/email?next=/me" className="mt-4 flex items-center gap-3 rounded-[var(--radius-lg)] bg-warning-soft p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink">
            <Mail className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-bold">Thêm email để lấy lại mật khẩu khi quên</span>
            <span className="block text-meta text-ink-soft">
              {session.login.pendingEmail
                ? `Đang chờ bạn bấm link xác nhận gửi tới ${maskEmail(session.login.pendingEmail)}`
                : "Tài khoản của bạn đang chỉ có số điện thoại"}
            </span>
          </span>
          <ChevronRight className="size-4 text-muted" />
        </Link>
      )}

      {/* Staff only: on a phone the top bar with the Admin link is hidden, so the way in is here. */}
      {session.isAdmin && (
        <Link href="/admin" className="mt-4 flex items-center gap-3 rounded-[var(--radius-lg)] bg-ink p-4 text-canvas">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface/15">
            <ShieldCheck className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-bold">Admin · Vận hành 360đẹp</span>
            <span className="block text-meta opacity-80">Duyệt đối tác, báo cáo, lịch hẹn, tiền</span>
          </span>
          <ChevronRight className="size-4" />
        </Link>
      )}

      {isPro ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Card className="p-4">
              <p className="text-label text-muted">Thực nhận (sau hoa hồng)</p>
              <p className="mt-1 text-lg font-semibold">{formatPrice(earnings)}</p>
            </Card>
            <Card className="flex items-center justify-between gap-2 p-4">
              <div>
                <p className="text-label text-muted">Nhận job mới</p>
                <p className="mt-1 text-body font-semibold">{state.acceptingJobs ? "Đang bật" : "Tạm nghỉ"}</p>
              </div>
              <Toggle
                label="Nhận job mới"
                checked={state.acceptingJobs}
                onChange={(value) => void act(() => actions.setAcceptingJobs(value), value ? "Đang nhận job mới" : "Đã tạm nghỉ nhận job")}
              />
            </Card>
          </div>
          <Menu
            items={[
              { href: "/studio/jobs", icon: BriefcaseBusiness, label: "Việc mới quanh bạn" },
              { href: "/studio/khach", icon: Contact, label: "Khách của bạn", sub: "Khách đã làm, số lần quay lại" },
              { href: "/studio/services", icon: Ticket, label: "Dịch vụ & bảng giá" },
              { href: "/studio/works", icon: ImagePlus, label: "Tác phẩm" },
              ...(MODEL_SERVICES_OPEN ? [{ href: "/studio/tuyen-mau", icon: Users, label: "Tuyển mẫu", sub: "Tìm mẫu luyện tay, chụp portfolio" }] : []),
              { href: "/studio/wallet", icon: Wallet, label: "Ví & thu nhập" },
              { href: "/studio/profile/edit", icon: UserRound, label: "Hồ sơ, giờ làm & khu vực" },
              { href: "/studio/profile", icon: ShieldCheck, label: "Xác minh & đánh giá" },
              ...(pro ? [{ href: `/pros/${pro.id}`, icon: UserRound, label: "Hồ sơ công khai & tác phẩm" }] : []),
              ...commonItems,
            ]}
          />
        </>
      ) : (
        <Menu
          items={[
            { href: "/saved", icon: Heart, label: "Đã lưu", sub: `${state.savedWorks.length} mẫu · đang theo dõi ${state.followedPros.length} người` },
            ...(MODEL_SERVICES_OPEN ? [CASTING_ITEM] : []),
            { href: "/requests", icon: Megaphone, label: "Yêu cầu đã đăng", sub: `${state.jobs.filter((j) => j.mine).length} yêu cầu` },
            {
              href: "/me/dia-chi",
              icon: MapPin,
              label: "Địa chỉ của tôi",
              sub: state.addresses.length ? `${state.addresses.length} địa chỉ đã lưu` : "Chưa có địa chỉ nào",
            },
            ...commonItems,
          ]}
        />
      )}

      <Card className="mt-4 divide-y divide-line">
        <button
          type="button"
          onClick={async () => {
            await actions.signOut()
            router.push("/")
          }}
          className="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left text-body font-medium text-danger"
        >
          <LogOut className="size-5" /> Đăng xuất
        </button>
      </Card>

      {/* The one way in to the partner side from a customer account. */}
      {!session.proId && (
        <Link href="/doi-tac" className="mt-6 flex min-h-14 items-center gap-3 px-1 text-body text-ink-soft hover:text-ink">
          <span className="min-w-0 flex-1">
            Bạn làm đẹp hoặc chụp ảnh cho khách? <span className="font-semibold text-ink underline underline-offset-2">Trở thành đối tác 360đẹp</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted" />
        </Link>
      )}
    </div>
  )
}

type MenuItem = { href: string; icon: React.ComponentType<{ className?: string }>; label: string; sub?: string }

/** Casting calls: shown once the model services open (lib/launch.ts). */
const CASTING_ITEM: MenuItem = { href: "/tuyen-mau", icon: Users, label: "Làm mẫu", sub: "Được làm đẹp miễn phí hoặc có thù lao" }

const commonItems: MenuItem[] = [
  { href: "/tin-nhan", icon: MessageSquare, label: "Tin nhắn" },
  { href: "/thong-bao", icon: Bell, label: "Thông báo" },
  { href: "/gioi-thieu", icon: Gift, label: "Giới thiệu bạn bè", sub: "Mã giới thiệu, thưởng và voucher của bạn" },
  { href: "/me/cai-dat", icon: Settings, label: "Cài đặt tài khoản" },
  { href: "/bao-cao", icon: Flag, label: "Báo cáo vấn đề", sub: "Gửi sự cố kèm ảnh, clip và theo dõi kết quả" },
  { href: "/tro-giup", icon: CircleHelp, label: "Trợ giúp & an toàn" },
  { href: "/chinh-sach", icon: ShieldCheck, label: "Chính sách phí, đặt lịch & huỷ" },
]

function Menu({ items }: { items: MenuItem[] }) {
  return (
    <Card className="mt-4 divide-y divide-line">
      {items.map((it) => {
        const Icon = it.icon
        return (
          <Link key={it.label} href={it.href} className="flex min-h-14 items-center gap-3.5 px-4 py-3 hover:bg-subtle/60">
            <Icon className="size-5 text-ink" />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-medium">{it.label}</span>
              {it.sub && <span className="block truncate text-meta text-muted">{it.sub}</span>}
            </span>
            <ChevronRight className="size-4 text-muted" />
          </Link>
        )
      })}
    </Card>
  )
}
