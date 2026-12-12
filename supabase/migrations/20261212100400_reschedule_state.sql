-- Lock before checking the offer so a concurrent cancellation or second reply
-- cannot move an ended appointment or overwrite an unanswered proposal.
CREATE OR REPLACE FUNCTION public.request_reschedule(p_booking uuid, p_starts_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bookings; me uuid := auth.uid(); who public.app_role; problem text;
begin
  select * into b from public.bookings where id = p_booking and me in (customer_id,pro_id) for update;
  if b is null then raise exception 'Không tìm thấy lịch hẹn.' using errcode = 'no_data_found'; end if;
  who := case when b.customer_id = me then 'customer' when b.pro_id = me then 'pro' end;
  if who is null then raise exception 'Không có quyền.' using errcode = 'insufficient_privilege'; end if;
  if b.in_cart or b.status not in ('pending', 'confirmed') or b.starts_at<=now() then
    raise exception 'Lịch hẹn này không thể đổi giờ.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.bookings c where c.parent_booking_id = b.id and c.in_cart) then
    raise exception 'Lịch nhiều món chưa đổi giờ được. Huỷ rồi đặt lại giúp 360dep nhé.' using errcode = 'check_violation';
  end if;
  if b.reschedule_to is not null then
    raise exception 'Đã có đề nghị đổi giờ đang chờ trả lời.' using errcode = 'check_violation';
  end if;
  if p_starts_at is null then
    raise exception 'Cần chọn giờ hẹn mới.' using errcode = 'check_violation';
  end if;
  problem := public.availability_problem(
    b.pro_id, b.template_id, b.variant_id, b.quantity, p_starts_at, b.at_home, b.lat, b.lng, b.id);
  if problem is not null then raise exception '%', problem using errcode = 'check_violation'; end if;

  update public.bookings set reschedule_to = p_starts_at, reschedule_by = who where id = p_booking;
  perform public.notify(
    case when who = 'customer' then b.pro_id else b.customer_id end,
    'reschedule_requested', 'Có đề nghị đổi giờ hẹn',
    to_char(p_starts_at at time zone public.app_timezone(), 'HH24:MI DD/MM'), '/bookings/' || p_booking);
end $function$;

CREATE OR REPLACE FUNCTION public.respond_reschedule(p_booking uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bookings; me uuid := auth.uid(); who public.app_role; problem text;
begin
  select * into b from public.bookings where id = p_booking and me in (customer_id,pro_id) for update;
  if b is null then raise exception 'Không tìm thấy lịch hẹn.' using errcode = 'no_data_found'; end if;
  who := case when b.customer_id = me then 'customer' when b.pro_id = me then 'pro' end;
  if who is null then raise exception 'Không có quyền.' using errcode = 'insufficient_privilege'; end if;
  if b.in_cart or b.status not in ('pending', 'confirmed') or b.starts_at<=now() then
    raise exception 'Lịch hẹn này không thể đổi giờ.' using errcode = 'check_violation';
  end if;
  if p_accept is null or b.reschedule_to is null then
    raise exception 'Không có đề nghị đổi giờ nào.' using errcode = 'check_violation';
  end if;
  if b.reschedule_by = who then
    raise exception 'Đề nghị này do bạn gửi, đợi bên kia trả lời.' using errcode = 'check_violation';
  end if;

  if not p_accept then
    update public.bookings set reschedule_to = null, reschedule_by = null where id = p_booking;
  else
    if exists (select 1 from public.bookings c where c.parent_booking_id = b.id and c.in_cart) then
      raise exception 'Không thể đổi riêng giờ của một dịch vụ trong giỏ.' using errcode = 'check_violation';
    end if;
    problem := public.availability_problem(
      b.pro_id, b.template_id, b.variant_id, b.quantity, b.reschedule_to, b.at_home, b.lat, b.lng, b.id);
    if problem is not null then raise exception '%', problem using errcode = 'check_violation'; end if;
    update public.bookings
      set starts_at = b.reschedule_to, reschedule_to = null, reschedule_by = null,
          -- A new time means a new deadline to call and accept.
          confirm_by = case when b.status = 'pending'
            then public.confirm_deadline(b.reschedule_to) else confirm_by end
      where id = p_booking;
  end if;
  perform public.notify(
    case when who = 'customer' then b.pro_id else b.customer_id end,
    'reschedule_answered',
    case when p_accept then 'Đổi giờ hẹn đã được đồng ý' else 'Đề nghị đổi giờ bị từ chối' end,
    '', '/bookings/' || p_booking);
end $function$;
