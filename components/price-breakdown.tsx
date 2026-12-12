"use client"

import * as React from "react"
import { CreditCard, HandCoins } from "lucide-react"
import { Card } from "@/components/ui"
import type { PaymentMethod, PriceQuote } from "@/lib/types"
import { formatPrice } from "@/lib/utils"

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  online: "Thanh toán online toàn bộ",
  cash: "Trả trực tiếp sau khi làm",
}

export function PriceBreakdown({
  quote,
  paymentMethod,
  forPro = false,
  waitingForQr = false,
  unverified = false,
  closed = false,
  received = false,
  discount = 0,
}: {
  quote: PriceQuote
  paymentMethod: PaymentMethod
  forPro?: boolean
  waitingForQr?: boolean
  unverified?: boolean
  closed?: boolean
  received?: boolean
  /** A 360dep voucher on the booking: the customer pays the freelancer this much less. */
  discount?: number
}) {
  const Icon = paymentMethod === "online" ? CreditCard : HandCoins
  const paid = quote.total - discount
  return (
    <Card className="space-y-2 p-4 text-body">
      <Line label="Giá dịch vụ" value={formatPrice(quote.servicePrice)} />
      <Line
        label={
          quote.distanceKm !== null
            ? `Phí di chuyển (~${quote.distanceKm.toLocaleString("vi-VN")} km)`
            : "Phí di chuyển"
        }
        value={quote.travelFee ? formatPrice(quote.travelFee) : "Miễn phí"}
      />
      {quote.urgentFee > 0 && <Line label="Phí đặt gấp" value={formatPrice(quote.urgentFee)} />}
      {!forPro && <Line label="Phí nền tảng" value={<span className="text-success">0đ · miễn phí cho khách</span>} />}
      <div className="flex justify-between border-t border-line pt-2 font-semibold">
        <span>{closed ? "Giá trị lịch ban đầu" : discount > 0 ? "Tổng" : "Tổng khách trả"}</span>
        <span>{formatPrice(quote.total)}</span>
      </div>
      {!closed && discount > 0 && (
        <>
          <Line label="Voucher 360dep" value={<span className="text-success">−{formatPrice(discount)}</span>} />
          <div className="flex justify-between font-semibold">
            <span>{paymentMethod === "online" || waitingForQr || unverified ? "Sau giảm giá" : forPro ? "Khách trả bạn" : "Bạn trả người làm"}</span>
            <span>{formatPrice(paid)}</span>
          </div>
          <p className="text-label text-ink-soft">
            {forPro
              ? `360dep cộng ${formatPrice(discount)} vào ví của bạn khi job hoàn thành, nên bạn vẫn nhận đủ giá.`
              : `360dep trả ${formatPrice(discount)} cho người làm thay bạn.`}
          </p>
        </>
      )}
      {!closed && <p className="flex items-center gap-1.5 text-label text-ink-soft">
        <Icon className="size-3.5" />
        {unverified ? "Chưa xác nhận trạng thái thanh toán" : waitingForQr ? "Chờ xác nhận QR · chưa thu trực tiếp" : received && paymentMethod === "cash" ? "Đã xác nhận nhận tiền trực tiếp" : PAYMENT_LABEL[paymentMethod]}
      </p>}

      {!closed && forPro && (
        <div className="space-y-1.5 border-t border-line pt-2">
          <Line label={`Hoa hồng 360dep (${Math.round(quote.commissionRate * 100)}% giá dịch vụ)`} value={`−${formatPrice(quote.commission)}`} />
          <div className="flex justify-between font-semibold text-success">
            <span>Bạn thực nhận</span>
            <span>{formatPrice(quote.payout)}</span>
          </div>
          {!waitingForQr && !unverified && <p className="text-label text-muted">
            {paymentMethod === "online"
              ? `Khách đã trả ${formatPrice(paid)} qua QR. Khoản chi ngân hàng bằng số tiền khách đã trả. Phí ${formatPrice(quote.commission)} được trừ riêng trong ví khi hoàn thành.`
              : `${received ? "Đã nhận" : "Thu"} ${formatPrice(paid)} trực tiếp từ khách. Khi bấm hoàn thành, phí ${formatPrice(quote.commission)} được trừ vào ví; thanh toán phí trước khi nhận đơn tiếp theo.`}{" "}
            Phí di chuyển và phí đặt gấp giữ nguyên 100% cho bạn.
          </p>}
        </div>
      )}
    </Card>
  )
}

function Line({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-ink-soft">
      <span>{label}</span>
      <span className="shrink-0 text-right">{value}</span>
    </div>
  )
}
