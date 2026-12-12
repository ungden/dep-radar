-- Keep the existing charge, wallet commission and voucher credit. The bank
-- transfer to the artist is the amount received, not a second net payout.
create function partner_private.booking_report_open(p_booking uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.reports r
    where r.status in ('open','reviewing') and (r.booking_id=p_booking or r.booking_id in (
      select id from public.bookings where parent_booking_id=p_booking and in_cart
    ))
  )
$$;
revoke all on function partner_private.booking_report_open(uuid) from public, anon, authenticated;

-- A new dispute can appear between requesting and reserving a payout. Check
-- both steps including child lines. Never interfere with recording a bank
-- transfer already made or with releasing the reservation.
create function partner_private.check_artist_cashout() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind='artist' and (tg_op='INSERT' or new.state='processing')
      and partner_private.booking_report_open(new.booking_id) then
    raise exception 'Lịch đang có báo cáo cần xử lý trước khi chi.' using errcode='check_violation';
  end if;
  return new;
end $$;
revoke all on function partner_private.check_artist_cashout() from public, anon, authenticated;
create trigger check_artist_cashout before insert or update of state on partner_private.booking_cashouts
for each row execute function partner_private.check_artist_cashout();

-- All clients fold the item rows into one appointment. Store a single voucher
-- on the parent so the wallet and cancellation triggers settle it exactly once.
create function partner_private.cart_amount_due(b public.bookings) returns int
language sql stable security definer set search_path='' as $$
  select (b.total-b.discount + coalesce(sum(x.total-x.discount),0))::int
  from public.bookings x where x.parent_booking_id=b.id and x.in_cart
$$;
revoke all on function partner_private.cart_amount_due(public.bookings) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_voucher(p_booking uuid, p_voucher uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bookings; v public.vouchers; cart_total int;
begin
  perform 1 from public.bookings where id = p_booking for update;
  b := public.booking_for_caller(p_booking, 'customer');
  if b.in_cart or b.paid_at is not null then
    raise exception 'Chỉ dùng voucher trên lịch chính chưa thanh toán.' using errcode = 'check_violation';
  end if;
  cart_total := partner_private.cart_amount_due(b);
  if b.status not in ('pending', 'confirmed') or b.starts_at <= now() then
    raise exception 'Chỉ dùng voucher trước giờ hẹn.' using errcode = 'check_violation';
  end if;
  if b.voucher_id is not null then
    raise exception 'Lịch hẹn này đã dùng voucher.' using errcode = 'check_violation';
  end if;
  select * into v from public.vouchers where id = p_voucher for update;
  if v is null or v.account_id <> b.customer_id then
    raise exception 'Không tìm thấy voucher.' using errcode = 'no_data_found';
  end if;
  if v.booking_id is not null or v.used_at is not null then
    raise exception 'Voucher đã được dùng.' using errcode = 'check_violation';
  end if;
  if v.expires_at < now() then
    raise exception 'Voucher đã hết hạn.' using errcode = 'check_violation';
  end if;
  if cart_total < v.min_total then
    raise exception 'Voucher dùng cho lịch hẹn từ %đ.', public.vnd(v.min_total) using errcode = 'check_violation';
  end if;
  update public.vouchers set booking_id = b.id where id = v.id;
  update public.bookings set voucher_id = v.id, discount = least(v.amount, cart_total) where id = b.id;
  perform public.notify(b.pro_id, 'booking_voucher', 'Khách dùng voucher 360dep',
    'Khách trả bạn ' || public.vnd(cart_total - least(v.amount, cart_total)) || 'đ; 360dep cộng '
      || public.vnd(least(v.amount, cart_total)) || 'đ vào ví khi job hoàn thành.',
    '/bookings/' || b.id);
end $function$;

CREATE OR REPLACE FUNCTION public.confirm_payment_received(p_booking uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bookings;
begin
  perform 1 from public.bookings where id = p_booking for update;
  b := public.booking_for_caller(p_booking, 'pro');
  if b.in_cart then
    raise exception 'Xác nhận nhận tiền trên lịch chính.' using errcode='check_violation';
  end if;
  if b.status not in ('confirmed', 'in_progress', 'completed') then
    raise exception 'Chỉ xác nhận được tiền của lịch hẹn đã nhận.' using errcode = 'check_violation';
  end if;
  if now() < b.starts_at - interval '15 minutes' then
    raise exception 'Xác nhận đã nhận tiền sau khi làm.' using errcode = 'check_violation';
  end if;
  if b.paid_at is not null then return; end if;
  update public.bookings set paid_at = now() where id = b.id;
  perform public.notify(b.customer_id, 'payment_received', 'Người làm đã xác nhận nhận tiền',
    'Đã nhận ' || public.vnd(partner_private.cart_amount_due(b)) || 'đ cho lịch hẹn này.', '/bookings/' || b.id);
end $function$;

create or replace function partner_private.booking_checkout(p_booking uuid, p_action text default 'read') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; cfg partner_private.checkout_settings; i partner_private.booking_invoices; c partner_private.booking_cashouts; charge int;
  artist_due boolean; payout_state text;
begin
  if p_action='read' then
    select * into b from public.bookings where id=p_booking;
  else
    select * into b from public.bookings where id=p_booking for update;
  end if;
  if b.id is null or auth.uid() is null or auth.uid() not in (b.customer_id,b.pro_id) or b.in_cart then
    raise exception 'Bạn không có quyền xem khoản thanh toán này.' using errcode='insufficient_privilege';
  end if;
  select * into cfg from partner_private.checkout_settings where id;
  select * into i from partner_private.booking_invoices where booking_id=b.id;
  if p_action <> 'read' and auth.uid() <> b.customer_id then raise exception 'Chỉ khách được đổi phương thức.' using errcode='insufficient_privilege'; end if;
  if p_action = 'issue' and i.booking_id is null then
    if not cfg.enabled or b.status <> 'confirmed' or b.paid_at is not null or b.starts_at <= now() then
      raise exception 'Lịch này chưa thể thanh toán QR.' using errcode='check_violation';
    end if;
    charge := partner_private.cart_amount_due(b);
    if charge <= 0 then raise exception 'Lịch không có số dư phải thu.' using errcode='check_violation'; end if;
    insert into partner_private.booking_invoices(booking_id,memo,amount,bin,account,holder,expires_at)
      values(b.id,'DB'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),charge,cfg.bin,cfg.account,cfg.holder,
        least(b.starts_at,now()+interval '20 minutes')) returning * into i;
  elsif p_action = 'cancel' then
    if i.paid_at is not null then raise exception 'QR đã được thanh toán.' using errcode='check_violation'; end if;
    delete from partner_private.booking_invoices where booking_id=b.id;
    i := null;
  elsif p_action not in ('read','issue') then
    raise exception 'Thao tác không hợp lệ.' using errcode='check_violation';
  end if;
  select * into c from partner_private.booking_cashouts where booking_id=b.id;
  artist_due := i.paid_at is not null and b.status='completed' and auth.uid()=b.pro_id and c.booking_id is null;
  if artist_due then
    payout_state := case
      when partner_private.booking_report_open(b.id) then 'review'
      when b.completed_at is null or b.completed_at + interval '24 hours' > now() then 'hold'
      when not exists (select 1 from public.pro_payout where pro_id=b.pro_id) then 'bank'
      else 'ready' end;
  end if;
  return jsonb_build_object(
    'watchQr', auth.uid()=b.pro_id and b.status='confirmed' and b.paid_at is null and
      ((cfg.enabled and b.starts_at>now()) or i.booking_id is not null),
    'payoutState', payout_state,
    'payoutAfter', case when artist_due then b.completed_at + interval '24 hours' end,
    'canIssue', cfg.enabled and auth.uid()=b.customer_id and b.status='confirmed' and b.starts_at>now() and b.paid_at is null
      and i.booking_id is null and partner_private.cart_amount_due(b)>0,
    'invoice', case when i.booking_id is null then null else jsonb_build_object('memo',i.memo,'amount',i.amount,'bin',i.bin,
      'account',i.account,'holder',i.holder,'expiresAt',i.expires_at,'paidAt',i.paid_at,'payable',i.paid_at is null and i.expires_at>now() and b.status='confirmed') end,
    'refundDue', i.paid_at is not null and b.status in ('cancelled','declined','expired','no_show') and auth.uid()=b.customer_id,
    'artistDue', artist_due and payout_state='ready',
    'cashout', case when c.booking_id is null then null else jsonb_build_object('kind',c.kind,'state',c.state,'amount',c.amount,'sentAt',c.sent_at) end
  );
end $$;
