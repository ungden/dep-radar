-- The visit owns status changes. In-visit add-ons (in_cart=false) remain independent.
create function partner_private.lock_admin_visit(p_id uuid) returns void
language plpgsql set search_path='' as $$
declare b public.bookings; line public.bookings;
begin
  select * into strict b from public.bookings where id=p_id for update;
  if b.in_cart then
    raise exception 'Hãy thao tác trên lịch chính của giỏ dịch vụ.' using errcode='check_violation';
  end if;
  for line in select * from public.bookings where parent_booking_id=b.id and in_cart order by id for update loop
    if line.status<>b.status then
      raise exception 'Các dịch vụ lệch trạng thái. Cần đối soát trước khi tiếp tục.' using errcode='check_violation';
    end if;
  end loop;
end $$;
revoke all on function partner_private.lock_admin_visit(uuid) from public,anon,authenticated;

-- Even a stale or non-admin client cannot independently finalize a cart line.
create function partner_private.check_cart_transition() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.bookings b where b.id=new.parent_booking_id and
    (b.status=new.status or (new.status='cancelled' and b.status in ('declined','expired','no_show')))) then
    raise exception 'Trạng thái dịch vụ phải theo lịch chính.' using errcode='check_violation';
  end if;
  return new;
end $$;
revoke all on function partner_private.check_cart_transition() from public,anon,authenticated;
create trigger require_cart_parent before update of status on public.bookings
for each row when (old.in_cart and old.status<>new.status) execute function partner_private.check_cart_transition();

-- Never discard amounts from service rows when counting visits.
create view partner_private.visits with (security_invoker=true) as
select b.id,b.pro_id,b.customer_id,b.created_at,b.starts_at,b.ends_at,b.completed_at,b.cancelled_at,
  b.status,b.cancelled_by,b.payment_method,b.paid_at,b.refunded_amount,b.template_id,b.district,b.city,b.confirm_by,b.at_home,
  coalesce(b.total,0)+coalesce(l.gross,0) as gross,b.discount+coalesce(l.discount,0) as discount,
  b.commission+coalesce(l.fee,0) as fee,b.service_price+coalesce(l.service,0) as service,
  l.mismatch
from public.bookings b left join lateral (
  select sum(x.total) gross,sum(x.discount) discount,sum(x.commission) fee,sum(x.service_price) service,
    bool_or(x.status<>b.status and not (x.status='cancelled' and b.status in ('declined','expired','no_show'))) mismatch
  from public.bookings x where x.parent_booking_id=b.id and x.in_cart
) l on true where not b.in_cart;
revoke all on partner_private.visits from public,anon,authenticated;
create index if not exists admin_visit_lines on public.bookings(parent_booking_id) where in_cart;
create index if not exists admin_visit_recent on public.bookings(created_at desc,id) where not in_cart;

CREATE OR REPLACE FUNCTION public.admin_cancel_booking(p_booking uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bookings; why text := left(trim(coalesce(p_reason, '')), 280);
begin
  perform public.require_admin();
  perform partner_private.lock_admin_visit(p_booking);
  if char_length(why) < 5 then raise exception 'Ghi lý do huỷ, hai bên sẽ đọc được.' using errcode = 'check_violation'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null then raise exception 'Không tìm thấy lịch hẹn.' using errcode = 'no_data_found'; end if;
  if b.status not in ('pending', 'confirmed', 'in_progress') then
    raise exception 'Lịch hẹn này không còn huỷ được.' using errcode = 'check_violation';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = null,
    cancel_reason = '360dep huỷ: ' || why where id = b.id;
  perform public.notify(b.customer_id, 'booking_cancelled', '360dep đã huỷ lịch hẹn', why, '/bookings/' || b.id);
  perform public.notify(b.pro_id, 'booking_cancelled', '360dep đã huỷ lịch hẹn', why, '/bookings/' || b.id);
  perform public.log_admin_action('booking:cancel', b.id, jsonb_build_object('reason', why, 'from', b.status));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_complete_booking(p_booking uuid, p_note text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bookings;
begin
  perform public.require_admin();
  perform partner_private.lock_admin_visit(p_booking);
  select * into b from public.bookings where id = p_booking;
  if b.id is null then raise exception 'Không tìm thấy lịch hẹn.' using errcode = 'no_data_found'; end if;
  if now() < b.starts_at then raise exception 'Chưa tới giờ hẹn.' using errcode = 'check_violation'; end if;
  perform public.finish_booking(b.id, 'admin');
  perform public.log_admin_action('booking:complete', b.id, jsonb_build_object('note', left(coalesce(p_note, ''), 300)));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_finance_summary(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text := public.app_timezone();
  lo timestamptz := (p_from::timestamp) at time zone tz;
  hi timestamptz := ((p_to + 1)::timestamp) at time zone tz;
  result jsonb;
begin
  perform public.require_admin();
  select jsonb_build_object(
    'completed', count(*) filter (where status = 'completed' and completed_at >= lo and completed_at < hi),
    'gmv', coalesce(sum(gross) filter (where status = 'completed' and completed_at >= lo and completed_at < hi), 0),
    'serviceRevenue', coalesce(sum(service) filter (where status = 'completed' and completed_at >= lo and completed_at < hi), 0),
    'commission', coalesce(sum(fee) filter (where status = 'completed' and completed_at >= lo and completed_at < hi), 0),
    'discounts', coalesce(sum(discount) filter (where status = 'completed' and completed_at >= lo and completed_at < hi), 0),
    'created', count(*) filter (where created_at >= lo and created_at < hi),
    'cancelled', count(*) filter (where status = 'cancelled' and cancelled_at >= lo and cancelled_at < hi),
    'noShows', count(*) filter (where status = 'no_show' and cancelled_at >= lo and cancelled_at < hi),
    'expired', count(*) filter (where status in ('expired', 'declined') and created_at >= lo and created_at < hi)
  ) into result from partner_private.visits;
  result := result || (select jsonb_build_object(
    'qrIn',coalesce(sum(i.amount) filter(where i.paid_at>=lo and i.paid_at<hi),0),
    'refunds',coalesce(sum(c.amount) filter(where c.sent_at>=lo and c.sent_at<hi and c.kind='refund'),0),
    'artistPaid',coalesce(sum(c.amount) filter(where c.sent_at>=lo and c.sent_at<hi and c.kind='artist'),0),
    'opening',coalesce(sum(i.amount) filter(where i.paid_at<lo and (c.sent_at is null or c.sent_at>=lo)),0),
    'closing',coalesce(sum(i.amount) filter(where i.paid_at<hi and (c.sent_at is null or c.sent_at>=hi)),0)
  ) from partner_private.booking_invoices i left join partner_private.booking_cashouts c using(booking_id)
    where i.paid_at is not null);

  result := result || (
    select jsonb_build_object(
      'topupsSepay', coalesce(sum(amount) filter (where kind = 'topup' and ref like 'sepay:%'), 0),
      'topupsStaff', coalesce(sum(amount) filter (where kind = 'topup' and coalesce(ref, '') not like 'sepay:%'), 0),
      'feesCharged', -coalesce(sum(amount) filter (where kind = 'commission'), 0),
      'adjustments', coalesce(sum(amount) filter (where kind in ('adjustment', 'refund')), 0),
      'voucherCredits', coalesce(sum(amount) filter (where kind = 'voucher'), 0),
      'referralPaid', coalesce(sum(amount) filter (where kind = 'referral'), 0),
      'noShowComp', coalesce(sum(amount) filter (where kind = 'no_show_comp'), 0)
    ) from public.wallet_entries where created_at >= lo and created_at < hi
  );

  -- Right now, not for the period: who owes and how much.
  result := result || (
    select jsonb_build_object('owing', count(*) filter (where bal < 0), 'owed', -coalesce(sum(bal) filter (where bal < 0), 0),
                              'credit', coalesce(sum(bal) filter (where bal > 0), 0))
    from (select pro_id, sum(amount) bal from public.wallet_entries group by pro_id) w
  );
  result := result || jsonb_build_object(
    'mcnCommission', (select coalesce(sum(amount),0) from public.mcn_commissions where status in ('held','paid') and completed_at >= lo and completed_at < hi),
    'mcnPaid', (select coalesce(sum(amount),0) from public.mcn_payouts where paid_at >= lo and paid_at < hi)
  );
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_finance_by_pro(p_from date, p_to date)
 RETURNS TABLE(pro_id uuid, slug text, display_name text, name_on_card text, identity text, phone text, city text, district text, completed bigint, gmv bigint, commission bigint, topups bigint, balance bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text := public.app_timezone();
  lo timestamptz := (p_from::timestamp) at time zone tz;
  hi timestamptz := ((p_to + 1)::timestamp) at time zone tz;
begin
  perform public.require_admin();
  return query
  select p.id, p.slug, p.display_name,
    (select c.name_on_card from public.identity_checks c where c.pro_id = p.id and c.status = 'verified' order by c.decided_at desc nulls last limit 1),
    p.identity_status::text, a.phone, p.city, p.district,
    (select count(*) from partner_private.visits b where b.pro_id = p.id and b.status = 'completed' and b.completed_at >= lo and b.completed_at < hi),
    (select coalesce(sum(b.gross), 0) from partner_private.visits b where b.pro_id = p.id and b.status = 'completed' and b.completed_at >= lo and b.completed_at < hi)::bigint,
    (select coalesce(sum(b.fee), 0) from partner_private.visits b where b.pro_id = p.id and b.status = 'completed' and b.completed_at >= lo and b.completed_at < hi)::bigint,
    (select coalesce(sum(w.amount), 0) from public.wallet_entries w where w.pro_id = p.id and w.kind = 'topup' and w.created_at >= lo and w.created_at < hi)::bigint,
    (select coalesce(sum(w.amount), 0) from public.wallet_entries w where w.pro_id = p.id)::bigint
  from public.pros p join public.accounts a on a.id = p.id
  order by 11 desc, 10 desc, p.display_name,p.id;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_finance_bookings(p_from date, p_to date)
 RETURNS TABLE(booking_id uuid, created_at timestamp with time zone, starts_at timestamp with time zone, completed_at timestamp with time zone, status text, customer_name text, pro_name text, template_id text, variant_id text, quantity integer, service_price integer, travel_fee integer, urgent_fee integer, discount integer, total integer, commission_rate numeric, commission integer, payment_method text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text := public.app_timezone();
  lo timestamptz := (p_from::timestamp) at time zone tz;
  hi timestamptz := ((p_to + 1)::timestamp) at time zone tz;
begin
  perform public.require_admin();
  return query
  select b.id, b.created_at, b.starts_at, b.completed_at, b.status::text, c.full_name, p.display_name,
    b.template_id, b.variant_id, b.quantity, b.service_price, b.travel_fee, b.urgent_fee, b.discount, b.total,
    b.commission_rate, b.commission, v.payment_method::text
  from public.bookings b join partner_private.visits v on v.id=case when b.in_cart then b.parent_booking_id else b.id end
  join public.accounts c on c.id = b.customer_id
  join public.pros p on p.id = b.pro_id
  where (v.completed_at >= lo and v.completed_at < hi) or (v.completed_at is null and v.created_at >= lo and v.created_at < hi)
  order by coalesce(v.completed_at,v.created_at),v.id,b.in_cart,b.id;
end $function$;

CREATE OR REPLACE FUNCTION partner_private.admin_booking_money(p_action text, p_booking uuid, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c partner_private.booking_cashouts; b public.bookings; ref text;
begin
  perform public.require_admin();
  if p_action='read' then
    return jsonb_build_object('settings',(select to_jsonb(s)-'id' from partner_private.checkout_settings s where id),
      'count',(select count(*) from partner_private.booking_cashouts),
      'cashouts',(select coalesce(jsonb_agg((to_jsonb(r)-'beneficiary'-'handled_by'-'bank'-'account'-'holder') || jsonb_build_object('mine',r.handled_by is not distinct from auth.uid()) || case when r.state='processing' and r.handled_by=auth.uid() then jsonb_build_object('bank',r.bank,'account',r.account,'holder',r.holder) else '{}'::jsonb end),'[]') from (
        select * from partner_private.booking_cashouts order by case state when 'processing' then 0 when 'queued' then 1 else 2 end,created_at desc,booking_id limit 100 offset greatest(0,coalesce((p_input->>'offset')::integer,0))) r));
  elsif p_action='configure' then
    update partner_private.checkout_settings set enabled=coalesce((p_input->>'enabled')::boolean,false),
      bin=nullif(trim(p_input->>'bin'),''),account=nullif(trim(p_input->>'account'),''),holder=nullif(trim(p_input->>'holder'),'') where id;
    perform public.log_admin_action('checkout_config',null,jsonb_build_object('enabled',p_input->>'enabled'));
    return '{}'::jsonb;
  end if;
  select * into b from public.bookings where id=p_booking for update;
  select * into c from partner_private.booking_cashouts where booking_id=p_booking for update;
  if c.booking_id is null then raise exception 'Không tìm thấy khoản chi.' using errcode='no_data_found'; end if;
  if p_action='reserve' and c.state='queued' then
    -- Cancellation releases the voucher. The settled invoice remains the refund authority.
    if not exists(select from partner_private.visits v join partner_private.booking_invoices i on i.booking_id=v.id
      where v.id=b.id and i.paid_at is not null and i.amount=c.amount and not coalesce(v.mismatch,false)
      and ((c.kind='refund' and v.status in ('cancelled','no_show','declined','expired'))
        or (c.kind='artist' and v.gross-v.discount=c.amount))) then
      raise exception 'Thông tin lịch hoặc số tiền chưa khớp. Cần đối soát trước khi chi.' using errcode='check_violation';
    end if;
    if c.kind='artist' and (b.status<>'completed' or exists(select 1 from public.reports where booking_id=b.id and status in ('open','reviewing'))) then
      raise exception 'Lịch đang bị giữ để đối soát.' using errcode='check_violation';
    end if;
    update partner_private.booking_cashouts set state='processing',handled_by=auth.uid() where booking_id=b.id;
  elsif p_action='sent' then
    ref:=upper(trim(coalesce(p_input->>'reference','')));
    if ref !~ '^[A-Z0-9-]{5,80}$' then raise exception 'Nhập mã giao dịch ngân hàng hợp lệ.' using errcode='check_violation'; end if;
    if c.state='sent' and c.bank_ref=ref then return '{}'::jsonb; end if;
    if c.state<>'processing' or c.handled_by is distinct from auth.uid() then raise exception 'Chỉ người đã giữ khoản chi được ghi nhận chuyển tiền.' using errcode='check_violation'; end if;
    perform pg_advisory_xact_lock(hashtextextended(ref,34));
    if exists(select 1 from public.mcn_payouts where bank_reference=ref) then raise exception 'Mã đã dùng cho MCN.' using errcode='unique_violation'; end if;
    update partner_private.booking_cashouts set state='sent',bank_ref=ref,sent_at=now() where booking_id=b.id;
    if c.kind='refund' then update public.bookings set refunded_amount=c.amount where id=b.id; end if;
    perform public.notify(c.beneficiary,'booking_cashout','Đã ghi nhận chuyển tiền','Xem trạng thái trong lịch hẹn.','/bookings/'||b.id);
  elsif p_action='release' and c.state='processing' then
    if coalesce(length(trim(p_input->>'reason')),0)<8 then raise exception 'Ghi lý do đã kiểm tra chưa chuyển.' using errcode='check_violation'; end if;
    update partner_private.booking_cashouts set state='queued',handled_by=null where booking_id=b.id;
  else raise exception 'Trạng thái đã thay đổi. Tải lại để kiểm tra.' using errcode='check_violation'; end if;
  perform public.log_admin_action('booking_cashout:'||p_action,b.id,jsonb_build_object('kind',c.kind,'amount',c.amount,'reference',ref,'reason',left(p_input->>'reason',200)));
  return '{}'::jsonb;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_customers(p_query text DEFAULT ''::text, p_limit integer DEFAULT 200)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, is_pro boolean, bookings bigint, completed bigint, cancelled bigint, no_shows bigint, spent bigint, last_booking_at timestamp with time zone, suspended_at timestamp with time zone, suspend_reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q text := lower(trim(coalesce(p_query, '')));
  digits text := case when q ~ '^[+0-9 .()-]+$' then regexp_replace(regexp_replace(q, '\D', '', 'g'), '^(84|0)', '') else '' end;
begin
  perform public.require_admin();
  return query
  select a.id, a.full_name, a.phone,
    -- Phone-only accounts carry a stand-in address (lib/auth/identifier.ts).
    case when u.email like '%@sdt.360dep.vn' or u.email like '%.local' then null else u.email end::text,
    a.created_at, exists (select 1 from public.pros p where p.id = a.id),
    count(b.id), count(b.id) filter (where b.status = 'completed'),
    count(b.id) filter (where b.status = 'cancelled' and b.cancelled_by = 'customer'),
    count(b.id) filter (where b.status = 'no_show'),
    coalesce(sum(b.gross - b.discount) filter (where b.status = 'completed'), 0)::bigint,
    max(b.starts_at), a.suspended_at, a.suspend_reason
  from public.accounts a
  left join auth.users u on u.id = a.id
  left join partner_private.visits b on b.customer_id = a.id
  where q = '' or lower(a.full_name) like '%' || q || '%' or a.phone like '%' || q || '%'
     or (char_length(digits) >= 3 and a.phone like '%' || digits || '%')
     or lower(coalesce(u.email, '')) like '%' || q || '%'
  group by a.id, u.email
  order by max(b.created_at) desc nulls last, a.created_at desc
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
end $function$;
CREATE OR REPLACE FUNCTION partner_private.support_page(p_customer uuid, p_filter text, p_skip int)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare person jsonb := null; notes jsonb := '[]'; rows jsonb; counts jsonb;
begin
  if not partner_private.support_access() then
    raise exception 'Bạn không có quyền xem bàn CSKH.' using errcode = 'insufficient_privilege';
  end if;
  if p_customer is not null then
    select jsonb_build_object('id', id, 'name', full_name, 'phone', phone)
      into person from public.accounts where id = p_customer;
    if not found then return null; end if;
    select coalesce(jsonb_agg(to_jsonb(n) order by n."createdAt" desc), '[]') into notes
    from (select n.id, n.body, n.created_at as "createdAt", a.full_name as author
      from partner_private.customer_notes n left join public.accounts a on a.id = n.author_id
      where n.customer_id = p_customer order by n.created_at desc limit 100) n;
  end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by r."startsAt" desc), '[]') into rows
  from (
    select b.id, b.customer_id as "customerId", a.full_name as customer,
      p.display_name as provider, coalesce(p.kind, 'artist') as kind,
      b.status::text as status, t.name as service, b.starts_at as "startsAt",
      b.cancel_reason as "reason",
      (select coalesce(jsonb_agg(to_jsonb(e) order by e."at", e.id), '[]')
       from (select e.id, e.event, e.happened_at as "at" from partner_private.booking_events e
         where e.booking_id = b.id order by e.happened_at desc, e.id desc limit 25) e) as events
    from public.bookings b join public.accounts a on a.id = b.customer_id
    join public.pros p on p.id = b.pro_id left join public.service_templates t on t.id = b.template_id
    where not b.in_cart and (p_customer is null or b.customer_id = p_customer)
      and (p_customer is not null or case p_filter
        when 'stalled' then (b.status = 'pending' and b.confirm_by <= now())
          or (b.status = 'confirmed' and b.started_at is null and b.ends_at < now()) or (b.status='in_progress' and b.ends_at < now())
        when 'live' then b.status in ('pending','confirmed','in_progress') and b.ends_at >= now()
        when 'failed' then b.status in ('expired','declined','cancelled','no_show') and b.created_at >= now() - interval '30 days'
        else b.created_at >= now() - interval '30 days' end)
    order by case when p_filter in ('live','stalled') then coalesce(b.confirm_by,b.starts_at) end, b.starts_at desc,b.id limit 100 offset greatest(0,p_skip)
  ) r;
  select jsonb_build_object(
    'waiting', count(*) filter (where status = 'pending'),
    'live', count(*) filter (where status = 'in_progress'),
    'stalled', count(*) filter (where (status = 'pending' and confirm_by <= now()) or (status = 'confirmed' and started_at is null and ends_at < now()) or (status='in_progress' and ends_at < now())),
    'failed', count(*) filter (where status in ('expired','declined','cancelled','no_show'))
  ) into counts from public.bookings
  where p_customer is null and not in_cart and (created_at >= now() - interval '30 days' or status in ('pending','confirmed','in_progress'));
  return jsonb_build_object('person', person, 'notes', notes, 'bookings', rows, 'counts', counts);
end $function$;

revoke all on function partner_private.support_page(uuid,text,int) from public,anon,authenticated;
create or replace function partner_private.support_desk(p_customer uuid,p_filter text) returns jsonb
language sql stable security definer set search_path='' as $$
 select partner_private.support_page(p_customer,p_filter,0)
$$;

-- Only accounts explicitly assigned a seat can use the corresponding desk.
alter table partner_private.support_staff add column desk_role text not null default 'support'
  check (desk_role in ('support','dispatch','finance'));
create or replace function partner_private.support_access() returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_admin() or exists(select from partner_private.support_staff s join public.accounts a on a.id=s.account_id
   where s.account_id=auth.uid() and a.suspended_at is null and s.desk_role in ('support','dispatch'))
$$;

create table partner_private.followups (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.accounts on delete cascade,
 job_id uuid references public.jobs on delete set null,
 owner_id uuid references public.accounts on delete set null,
 state text not null check (state in ('new','called','callback','won','lost','done')),
 due_at timestamptz, note text not null check (length(note) between 1 and 800),
 updated_at timestamptz not null default now(), version integer not null default 1,
 check (state<>'callback' or due_at is not null)
);
alter table partner_private.followups enable row level security;
revoke all on partner_private.followups from public,anon,authenticated;
create index followups_due on partner_private.followups(due_at,updated_at);
create unique index followups_active_job on partner_private.followups(job_id)
 where state in ('new','called','callback');

create function partner_private.fold_search(s text) returns text
language sql immutable strict set search_path='' as $$
 select translate(lower(normalize(s)), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')
$$;
revoke all on function partner_private.fold_search(text) from public,anon,authenticated;

create function partner_private.operations(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); staff_role text; target uuid:=(p->>'id')::uuid; cust uuid:=(p->>'customer')::uuid;
 own uuid:=(p->>'owner')::uuid; job uuid:=(p->>'job')::uuid; f partner_private.followups;
 q text:=left(trim(coalesce(p->>'q','')),100); mode text:=coalesce(p->>'filter','');
 skip int:=greatest(0,coalesce((p->>'offset')::int,0)); result jsonb; team jsonb;
 since_ts timestamptz:=now()-make_interval(days=>least(90,greatest(1,coalesce((p->>'days')::int,30))));
begin
 if public.is_admin() then staff_role:='admin';
 else
   select s.desk_role into staff_role from partner_private.support_staff s join public.accounts a on a.id=s.account_id
     where a.id=me and a.suspended_at is null;
 end if;
 if staff_role is null then raise insufficient_privilege; end if;
 if p_action='access' then return jsonb_build_object('role',staff_role,'me',me); end if;

 if p_action='team' and staff_role='admin' then
   if target is not null then
     if target=me or not exists(select from public.accounts where id=target and not is_admin
          and (mode='remove' or suspended_at is null)) then
       raise exception 'Chỉ phân quyền cho tài khoản nhân viên hợp lệ.' using errcode='check_violation';
     end if;
     if mode='remove' then delete from partner_private.support_staff where account_id=target;
     else
       insert into partner_private.support_staff(account_id,desk_role) values(target,mode)
       on conflict(account_id) do update set desk_role=excluded.desk_role,granted_at=now();
     end if;
     if mode in ('remove','finance') then
       update partner_private.followups set owner_id=null,version=version+1,updated_at=now()
       where owner_id=target and state not in ('won','lost','done');
     end if;
     perform public.log_admin_action('staff:'||mode,target,'{}');
   end if;
   return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.full_name,'role',s.desk_role,
     'phone',a.phone,'suspended',a.suspended_at is not null) order by a.full_name),'[]')
     from partner_private.support_staff s join public.accounts a on a.id=s.account_id);
 end if;

 if p_action='ledger' and staff_role in ('admin','finance') then
   return (select coalesce(jsonb_agg(r),'[]') from (
     select i.booking_id id,i.memo,i.amount,i.paid_at,i.expires_at,i.inbound_ref,b.status,
       c.kind,c.state,c.sent_at,c.bank_ref,c.amount as outgoing,a.full_name handler,
       case when i.paid_at is not null and b.status in ('cancelled','declined','no_show','expired') then i.amount
         else b.gross-b.discount end as due,b.mismatch,
       exists(select from public.reports t where t.status in ('open','reviewing') and
         (t.booking_id=b.id or t.booking_id in (select id from public.bookings where in_cart and parent_booking_id=b.id))) disputed
     from partner_private.booking_invoices i join partner_private.visits b on b.id=i.booking_id
     left join partner_private.booking_cashouts c using(booking_id) left join public.accounts a on a.id=c.handled_by
     where (mode='' or (mode='held' and i.paid_at is not null and c.sent_at is null)
       or (mode='sent' and c.sent_at is not null) or (mode='unpaid' and i.paid_at is null))
       and (q='' or position(lower(q) in lower(concat_ws(' ',i.booking_id,i.memo,i.inbound_ref,c.bank_ref)))>0)
     order by (i.paid_at is not null and c.sent_at is null) desc,i.paid_at asc nulls last,i.booking_id
     limit 51 offset skip) r);
 end if;

 if p_action='visits' and staff_role='admin' then
   return (select coalesce(jsonb_agg(r),'[]') from (
     select b.id,b.status,b.starts_at,b.created_at,b.district,b.at_home,b.confirm_by,case when b.status in ('cancelled','declined','expired','no_show') then 0 else b.gross-b.discount end as total,
       a.full_name customer,pr.display_name provider,pr.slug,svc.labels,b.mismatch
     from partner_private.visits b join public.accounts a on a.id=b.customer_id join public.pros pr on pr.id=b.pro_id
     cross join lateral (select string_agg(coalesce(t.name,x.template_id),' + ' order by x.in_cart,x.id) labels
       from public.bookings x left join public.service_templates t on t.id=x.template_id
       where x.id=b.id or (x.in_cart and x.parent_booking_id=b.id)) svc
     where (target is null or b.pro_id=target) and (mode='all' or b.status::text=mode or (mode='today' and (b.starts_at at time zone public.app_timezone())::date=(now() at time zone public.app_timezone())::date and b.status in ('pending','confirmed','in_progress','completed'))
       or (mode='closed' and b.status in ('declined','expired')) or (mode='overdue' and b.status='pending' and b.confirm_by<now())
       or (mode='mismatch' and b.mismatch))
       and (q='' or position(partner_private.fold_search(q) in partner_private.fold_search(concat_ws(' ',b.id,a.full_name,a.phone,pr.display_name,b.district,b.city,svc.labels)))>0
         or exists(select from public.bookings line where line.in_cart and line.parent_booking_id=b.id and line.id::text=lower(q)))
       and (nullif(p->>'from','') is null or b.starts_at>=(p->>'from')::date::timestamp at time zone public.app_timezone())
       and (nullif(p->>'to','') is null or b.starts_at<((p->>'to')::date+1)::timestamp at time zone public.app_timezone())
     order by case when mode in ('pending','overdue') then b.confirm_by end,b.created_at desc,b.id limit 51 offset skip) r);
 end if;

 if p_action='export' and staff_role='admin' then
   return (select coalesce(jsonb_agg(r),'[]') from (
     select x.*,v.id visit_id,case when not b.in_cart then case when v.status in ('cancelled','declined','no_show','expired')
         then 0 else v.gross-v.discount end end due,
       case when not b.in_cart and i.paid_at is not null then i.amount end received,
       case when not b.in_cart and i.paid_at is null then v.paid_at end direct_confirmed_at,
       case when not b.in_cart then i.inbound_ref end receipt,
       case when not b.in_cart then v.refunded_amount end refunded,
       case when not b.in_cart then c.bank_ref end outgoing_ref,
       case when not b.in_cart and c.sent_at is not null and c.kind='artist' then c.amount end artist_paid
     from public.admin_finance_bookings((p->>'from')::date,(p->>'to')::date) x
     join public.bookings b on b.id=x.booking_id
     join partner_private.visits v on v.id=case when b.in_cart then b.parent_booking_id else b.id end
     left join partner_private.booking_invoices i on i.booking_id=v.id
     left join partner_private.booking_cashouts c on c.booking_id=v.id
     order by coalesce(v.completed_at,v.created_at),v.id,b.in_cart,b.id limit 500 offset skip) r);
 end if;


 if p_action='insights' and staff_role='admin' then
   return jsonb_build_object(
    'funnel',(select coalesce(jsonb_object_agg(step,n),'{}') from (
       select step,count(*) n from marketplace_metrics.marketplace_steps where created_at>=greatest(since_ts,now()-interval '30 days') group by step) t),
    'demand',(select coalesce(jsonb_agg(r),'[]') from (
       select j.city,j.district,t.name service,extract(hour from j.starts_at at time zone public.app_timezone()) as hour,
         count(*) requests,count(*) filter(where j.status='booked') booked,
         count(*) filter(where j.status in ('expired','closed') and j.booking_id is null) missed,
         count(*) filter(where j.notified=0) unreached,count(*) filter(where b.status='completed') completed
       from public.jobs j join public.service_templates t on t.id=j.template_id left join public.bookings b on b.id=j.booking_id
       where j.created_at>=since_ts group by 1,2,3,4 order by missed desc,requests desc,1,2,3,4 limit 51 offset skip) r),
    'providers',(select coalesce(jsonb_agg(r),'[]') from (
       select pr.slug,pr.display_name,pr.city,pr.district,pr.accepting_jobs,pr.hours_confirmed,pr.published,
         nullif(pr.avatar_path,'') is not null avatar,
         (select count(*) from public.works w where w.pro_id=pr.id and w.hidden_at is null) works,
         (select count(*) from public.pro_services s where s.pro_id=pr.id and s.active) services,
         count(b.id) visits,count(*) filter(where b.status='completed') completed,
         count(*) filter(where b.status='declined' or (b.status='cancelled' and b.cancelled_by='pro')) cancelled,
         count(*) filter(where b.status='expired') expired,count(*) filter(where b.status='no_show') no_show,
         count(*) filter(where b.started_at>b.starts_at+interval '15 minutes') late,
         (select count(*) from public.reports t where t.target_account_id=pr.id and t.created_at>=since_ts) reports
       from public.pros pr left join public.bookings b on b.pro_id=pr.id and not b.in_cart and b.created_at>=since_ts
       where pr.suspended_at is null group by pr.id
       order by reports desc,cancelled desc,expired desc,visits desc,pr.published desc,pr.id limit 51 offset skip) r));
 end if;

 if staff_role not in ('admin','dispatch','support') then raise insufficient_privilege; end if;
 if p_action='desk' then
   if cust is not null then perform public.log_admin_action('staff:customer',cust,'{}'); end if;
   return partner_private.support_page(cust,mode,skip);
 end if;
 if p_action='find' then
   if q !~ '^[+0-9 .()-]{9,24}$' and q !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
     raise exception 'Nhập đủ số điện thoại hoặc mã lịch.' using errcode='check_violation';
   end if;
   select coalesce(jsonb_agg(r),'[]') into result from (
     select a.id,a.full_name as name,right(a.phone,4) tail
     from public.accounts a where (length(regexp_replace(q,'[^0-9]','','g'))>=9
       and regexp_replace(regexp_replace(a.phone,'[^0-9]','','g'),'^(84|0)','')=regexp_replace(regexp_replace(q,'[^0-9]','','g'),'^(84|0)',''))
       or a.id=(select b.customer_id from public.bookings b where b.id::text=lower(q)) limit 10) r;
   perform public.log_admin_action('staff:lookup',null,jsonb_build_object('matches',jsonb_array_length(result)));
   return result;
 end if;

 if p_action='dispatch' and staff_role in ('admin','dispatch') then
   return (select coalesce(jsonb_agg(r),'[]') from (
     select j.id,j.customer_id,j.starts_at,j.district,j.city,j.price,j.quantity,j.notified,j.status,t.name service,
       a.full_name customer,a.phone, ticket.id followup,ow.full_name owner,ticket.note,
       (select coalesce(jsonb_agg(c),'[]') from (
         select pr.id,pr.display_name,pr.district,pa.phone,public.listed_price(pr.id,j.template_id,j.variant_id) price
         from public.pros pr join public.accounts pa on pa.id=pr.id
         where j.status='open' and pr.published and pr.suspended_at is null and pa.suspended_at is null
           and pr.accepting_jobs and pr.city=j.city and public.job_problem(pr.id,j) is null
         order by (pr.district=j.district) desc,pr.rating_avg desc nulls last,pr.id limit 10) c) candidates
     from public.jobs j join public.accounts a on a.id=j.customer_id join public.service_templates t on t.id=j.template_id
     left join partner_private.followups ticket on ticket.job_id=j.id and ticket.state in ('new','called','callback')
     left join public.accounts ow on ow.id=ticket.owner_id
     where (j.status='open' or (j.status='expired' and j.starts_at>now()-interval '2 hours'))
       and (q='' or position(partner_private.fold_search(q) in partner_private.fold_search(concat_ws(' ',j.district,j.city,t.name)))>0)
     order by (j.status='open') desc,j.starts_at,j.id limit 21 offset skip) r);
 end if;
 if p_action='invite' and staff_role in ('admin','dispatch') then
   perform 1 from public.jobs where id=job for update;
   if not exists(select from public.jobs j join public.pros pr on pr.id=target join public.accounts a on a.id=pr.id
       where j.id=job and j.status='open' and pr.published and pr.suspended_at is null and a.suspended_at is null
       and pr.accepting_jobs and public.job_problem(pr.id,j) is null) then
     raise exception 'Yêu cầu hoặc đối tác không còn phù hợp.' using errcode='check_violation';
   end if;
   if exists(select from public.admin_actions where action='staff:invite' and target_id=job
       and detail->>'provider'=target::text and created_at>now()-interval '15 minutes') then
     raise exception 'Đã nhắc đối tác này trong 15 phút qua.' using errcode='check_violation';
   end if;
   insert into public.notifications(account_id,kind,title,body,link)
     select target,'job_new','360đẹp mời nhận việc',t.name||' · '||j.district||' · '||
       to_char(j.starts_at at time zone public.app_timezone(),'HH24:MI DD/MM')||'. Xem và xác nhận nếu phù hợp.','/studio/jobs'
     from public.jobs j join public.service_templates t on t.id=j.template_id where j.id=job;
   perform public.log_admin_action('staff:invite',job,jsonb_build_object('provider',target));
   return '{}'::jsonb;
 end if;

 if p_action='save' then
   if target is not null then
     select * into strict f from partner_private.followups where id=target for update;
     if f.version is distinct from (p->>'version')::int or
       (f.owner_id is not null and f.owner_id<>me and staff_role<>'admin' and exists(
        select from public.accounts where id=f.owner_id and suspended_at is null)) then
       raise exception 'Ca đã thay đổi hoặc đang do nhân viên khác xử lý.' using errcode='check_violation';
     end if;
     cust:=f.customer_id; job:=f.job_id;
   end if;
   if job is not null and not exists(select from public.jobs where id=job and customer_id=cust) then raise insufficient_privilege; end if;
   if own is null or not exists(select from public.accounts a left join partner_private.support_staff s on s.account_id=a.id
     where a.id=own and a.suspended_at is null and (a.is_admin or s.desk_role in ('support','dispatch'))) then
     raise exception 'Chọn nhân viên phụ trách.' using errcode='check_violation';
   end if;
   if coalesce(length(trim(p->>'note')),0) not between 1 and 800 or (mode='callback' and nullif(p->>'due','') is null) then
     raise exception 'Cần ghi nội dung và giờ nếu hẹn gọi lại.' using errcode='check_violation';
   end if;
   if target is null then
     insert into partner_private.followups(customer_id,owner_id,job_id,state,note,due_at)
     values(cust,own,job,mode,trim(p->>'note'),case when mode='callback' then (p->>'due')::timestamptz end)
     returning id into target;
   else
     update partner_private.followups set state=mode,note=trim(p->>'note'),owner_id=own,
       due_at=case when mode='callback' then (p->>'due')::timestamptz end,version=version+1,updated_at=now()
       where id=target;
   end if;
   insert into partner_private.customer_notes(customer_id,body) values(cust,trim(p->>'note'));
   perform public.log_admin_action('staff:case',target,jsonb_build_object('owner',own,'state',mode));
   return jsonb_build_object('id',target);
 end if;
 if p_action='cases' then
   select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.full_name) order by a.full_name),'[]')
   into team from public.accounts a left join partner_private.support_staff s on s.account_id=a.id
   where a.suspended_at is null and (a.is_admin or s.desk_role in ('support','dispatch'));
   return jsonb_build_object('team',team,'items',(select coalesce(jsonb_agg(r),'[]') from (
     select x.*,a.full_name as customer,ow.full_name as owner,ow.suspended_at is not null as suspended
     from partner_private.followups x join public.accounts a on a.id=x.customer_id left join public.accounts ow on ow.id=x.owner_id
     where (cust is null or x.customer_id=cust) and (mode='all' or x.state=mode or
       (mode='active' and x.state in ('new','called','callback')) or
       (mode='mine' and x.owner_id=me and x.state in ('new','called','callback')) or (mode='due' and x.due_at<=now()))
     order by x.due_at nulls last,x.updated_at desc,x.id limit 51 offset skip) r));
 end if;
 raise insufficient_privilege;
end $$;

create function public.desk_operations(p_action text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select partner_private.operations(p_action,p)
$$;
revoke all on function public.desk_operations(text,jsonb),partner_private.operations(text,jsonb) from public,anon;
grant execute on function public.desk_operations(text,jsonb),partner_private.operations(text,jsonb) to authenticated;


-- Expire only roots. The existing booking_addons_follow trigger cancels their lines.
CREATE OR REPLACE FUNCTION public.expire_stale_bookings()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int;
begin
  with expired as (
    update public.bookings
      set status = 'expired', cancelled_at = now(),
          cancel_reason = 'Chuyên viên không xác nhận trong thời gian quy định'
      where not in_cart and status = 'pending' and confirm_by < now()
      returning id, customer_id, pro_id
  )
  select count(*) into n from expired;

  insert into public.notifications (account_id, kind, title, body, link)
  select b.customer_id, 'booking_expired', 'Lịch hẹn đã hết hạn chờ',
         'Chuyên viên không xác nhận kịp. Bạn có thể chọn chuyên viên khác.', '/bookings/' || b.id
  from public.bookings b
  where not b.in_cart and b.status = 'expired' and b.cancelled_at > now() - interval '1 minute';

  insert into public.notifications (account_id, kind, title, body, link)
  select b.pro_id, 'booking_expired', 'Một lịch đã hết hạn nhận',
         'Bạn chưa nhận lịch kịp nên lịch đã tự huỷ, khách được báo để chọn người khác.', '/bookings/' || b.id
  from public.bookings b
  where not b.in_cart and b.status = 'expired' and b.cancelled_at > now() - interval '1 minute';

  return n;
end $function$;

-- Stable ordering across CSV pages for entries created in the same transaction.
CREATE OR REPLACE FUNCTION public.admin_wallet_entries(p_from date, p_to date)
 RETURNS TABLE(entry_id uuid, created_at timestamp with time zone, pro_name text, pro_slug text, kind text, amount integer, ref text, note text, booking_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text := public.app_timezone();
  lo timestamptz := (p_from::timestamp) at time zone tz;
  hi timestamptz := ((p_to + 1)::timestamp) at time zone tz;
begin
  perform public.require_admin();
  return query
  select w.id, w.created_at, p.display_name, p.slug, w.kind, w.amount, w.ref, w.note, w.booking_id
  from public.wallet_entries w join public.pros p on p.id = w.pro_id
  where w.created_at >= lo and w.created_at < hi
  order by w.created_at,w.id;
end $function$;
