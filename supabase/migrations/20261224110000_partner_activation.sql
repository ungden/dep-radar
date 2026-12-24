-- Getting partners from sign-up to their first customer.
--
-- On 24/12/2026 ten real partners had stopped half way. Three were stuck on
-- "Nơi phục vụ", where a freelancer has one possible answer. Two had been
-- reminded three times that everything was ready while the button was still
-- locked. The app had no way to add a profile photo.
--
-- 1. A freelancer's draft takes jobs at the customer's place from the start.
-- 2. A profile photo is enough to ask for review; work photos are optional.
-- 3. The reminders look at the same facts as the submit button.
-- 4. The funnel also counts service pages and the sign-in step.
-- 5. support_growth(): the funnel to a finished job, and who is stuck where.

-- 1 ---------------------------------------------------------------------------

create or replace function partner_private.create_partner(p_title text,p_city text,p_district text,p_categories public.category_id[])
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid:=auth.uid(); s text; who text;
begin
  if me is null then raise exception 'Cần đăng nhập.' using errcode='insufficient_privilege'; end if;
  if not exists(select 1 from public.accounts where id=me and coalesce(phone,'')<>'') then
    raise exception 'Thêm số điện thoại trước khi mở hồ sơ đối tác.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text,0));
  select slug into s from public.pros where id=me;
  if s is not null then return s; end if;
  if char_length(trim(coalesce(p_title,''))) not between 3 and 80 or coalesce(cardinality(p_categories),0)=0 then
    raise exception 'Chọn nghề và viết giới thiệu từ 3 đến 80 ký tự.' using errcode='check_violation'; end if;
  select full_name into who from public.accounts where id=me;
  s:='doi-tac-'||replace(me::text,'-','');
  insert into public.pros(id,slug,title,city,district,categories,home_service,accepting_jobs)
    values(me,s,trim(p_title),p_city,p_district,p_categories,true,false);
  update public.accounts set active_role='pro' where id=me;
  return s;
end $$;

-- Drafts stuck on that step. Nothing becomes public: they still have to be sent and approved.
do $$
begin
  perform set_config('app.system_write','on',true);
  update public.pros set home_service=true
    where not home_service and not published and kind='artist' and suspended_at is null
      and review_status in ('draft','changes_requested') and coalesce(trim(studio_address),'')='';
  perform set_config('app.system_write','',true);
end $$;

-- 2 ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.guard_pro_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  deleting boolean := coalesce(current_setting('app.deleting_account', true), '') = old.id::text;
  system boolean := coalesce(current_setting('app.system_write', true), '') = 'on';
begin
  -- delete_my_account() writes the tombstone itself; nothing below applies to it.
  if deleting or system then
    return new;
  end if;
  -- Your own profile is a partner's profile, admin or not: an admin who is
  -- also a partner goes through the same review, and it is logged.
  if not public.is_privileged() or (select auth.uid()) = old.id then
    new.identity_status := old.identity_status;
    new.identity_name := old.identity_name;
    new.adult := old.adult;
    new.birth_year := old.birth_year;
    new.suspended_at := old.suspended_at;
    new.completed_jobs := old.completed_jobs;
    new.response_minutes := old.response_minutes;
    new.rating_avg := old.rating_avg;
    new.rating_count := old.rating_count;
    new.slug := old.slug;
    new.review_status := old.review_status;
    new.review_note := old.review_note;
    new.review_requested_at := old.review_requested_at;
    new.reviewed_at := old.reviewed_at;
    if new.published and not old.published then
      if not exists (select 1 from public.pro_services s where s.pro_id = new.id and s.active)
         or not exists (select 1 from public.working_hours w where w.pro_id = new.id)
         -- App versions up to 1.6.1 cannot set a profile photo; a work photo still opens the profile there.
         or (coalesce(new.avatar_path, '') = ''
             and not exists (select 1 from public.works k where k.pro_id = new.id and k.hidden_at is null)) then
        raise exception 'Cần ít nhất 1 dịch vụ, giờ làm việc và ảnh đại diện trước khi mở hồ sơ.'
          using errcode = 'check_violation';
      end if;
      if old.review_status <> 'approved' then
        new.published := false;
        new.review_status := 'pending';
        new.review_requested_at := now();
      end if;
    end if;
    if new.accepting_jobs and not old.accepting_jobs and public.wallet_below_floor(new.id) then
      raise exception 'Thanh toán phí của đơn trước để nhận lịch mới.' using errcode = 'check_violation';
    end if;
  elsif new.published and not old.published
        and new.review_status is not distinct from old.review_status and old.review_status <> 'approved' then
    new.review_status := 'approved';
    new.reviewed_at := coalesce(new.reviewed_at, now());
    -- An admin publishing someone's profile directly is a decision too.
    if (select auth.uid()) is not null then
      insert into public.ai_decisions (subject, pro_id, decision, reasons, summary, model, input)
      values ('pro_profile', new.id, 'approved', '{}', 'Admin mở hồ sơ trực tiếp, không qua AI.', 'admin',
              jsonb_build_object('admin', (select auth.uid())));
    end if;
  end if;
  -- A verified freelancer is shown under the name on their ID card.
  if coalesce(new.identity_name, '') <> '' and new.identity_status = 'verified' then
    new.display_name := new.identity_name;
  end if;
  if coalesce(new.display_name, '') = '' then
    new.display_name := old.display_name;
  end if;
  return new;
end $function$;

-- The same rule when a person approves it.
CREATE OR REPLACE FUNCTION public.admin_decide_profile(p_pro uuid, p_decision text, p_note text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.pros;
  s public.ai_decisions;
  note text := nullif(trim(coalesce(p_note, '')), '');
  missing text[] := '{}';
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if not public.is_admin() then
    raise exception 'Không có quyền.' using errcode = 'insufficient_privilege';
  end if;
  if p_decision not in ('approved', 'changes_requested', 'rejected') then
    raise exception 'Quyết định không hợp lệ: %', p_decision using errcode = 'check_violation';
  end if;
  if p_decision <> 'approved' and note is null then
    raise exception 'Ghi lý do để đối tác biết cần sửa gì.' using errcode = 'check_violation';
  end if;
  select * into p from public.pros where id = p_pro for update;
  if p.id is null then
    raise exception 'Không tìm thấy hồ sơ.' using errcode = 'no_data_found';
  end if;
  if p.suspended_at is not null then
    raise exception 'Hồ sơ đang tạm khoá. Mở khoá trước.' using errcode = 'check_violation';
  end if;
  if p_decision = 'approved' then
    if p.published and p.review_status = 'approved' then
      raise exception 'Hồ sơ này đang hiện với khách rồi.' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.pro_services x where x.pro_id = p_pro and x.active) then
      missing := missing || 'dịch vụ'::text;
    end if;
    if not exists (select 1 from public.working_hours x where x.pro_id = p_pro) then
      missing := missing || 'giờ làm'::text;
    end if;
    if coalesce(p.avatar_path, '') = ''
       and not exists (select 1 from public.works x where x.pro_id = p_pro and x.hidden_at is null) then
      missing := missing || 'ảnh đại diện'::text;
    end if;
    if cardinality(missing) > 0 then
      raise exception 'Chưa duyệt được: hồ sơ còn thiếu %.', array_to_string(missing, ', ') using errcode = 'check_violation';
    end if;
  elsif p.review_status = p_decision and not p.published and p.review_note is not distinct from note then
    raise exception 'Hồ sơ này đã như vậy rồi.' using errcode = 'check_violation';
  end if;

  -- The AI's latest suggestion for the request waiting, if there is one.
  if p.review_status = 'pending' then
    select * into s from public.ai_decisions d
    where d.pro_id = p_pro and d.subject = 'pro_profile' and d.decision <> 'skipped'
      and d.created_at >= coalesce(p.review_requested_at, '-infinity')
    order by d.created_at desc limit 1
    for update;
    if s.id is not null then
      update public.ai_decisions set overridden_by = auth.uid(), overridden_at = now(),
        override_decision = p_decision, override_note = note
      where id = s.id;
    end if;
  end if;

  perform set_config('app.system_write', 'on', true);
  if p_decision = 'approved' then
    -- Takes jobs at once, unless the wallet is past its limit (the same rule the partner's own switch follows).
    update public.pros set published = true, accepting_jobs = not public.wallet_below_floor(p_pro), review_status = 'approved', review_note = null,
      reviewed_at = now(), review_requested_at = coalesce(review_requested_at, now())
    where id = p_pro;
    if s.id is not null then
      update public.works set ai_checked_at = now()
      where pro_id = p_pro and ai_checked_at is null
        and id in (select x::uuid from jsonb_array_elements_text(coalesce(s.input -> 'work_ids', '[]')) x where x ~* uuid_re);
    end if;
    perform public.notify(p_pro, 'profile_approved', 'Hồ sơ đã được duyệt',
      'Hồ sơ của bạn đang hiện với khách và đang nhận lịch mới.', '/studio');
  else
    update public.pros set published = false, review_status = p_decision, review_note = note, reviewed_at = now()
    where id = p_pro;
    perform public.notify(p_pro, 'profile_review',
      case when p_decision = 'rejected' then 'Hồ sơ chưa được duyệt: ' else 'Hồ sơ cần chỉnh: ' end || left(split_part(note, E'\n', 1), 80),
      note || E'\nSửa xong bấm "Gửi duyệt lại".', '/studio/profile/edit');
  end if;
  perform set_config('app.system_write', '', true);

  perform public.log_admin_action('profile_review', p_pro, jsonb_build_object(
    'decision', p_decision, 'note', note, 'from', p.review_status, 'was_published', p.published,
    'ai_suggestion', s.decision, 'name', p.display_name));
end $function$;

-- 3 ---------------------------------------------------------------------------

-- What still keeps a profile from being sent for review. The same conditions as
-- partnerProgress() (lib/partner.ts), guard_partner_setup() and guard_pro_update().
create function partner_private.missing_steps(p_pro uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when not exists (
      select 1 from public.pro_services s join public.pro_service_prices v on v.pro_id = s.pro_id and v.template_id = s.template_id
      where s.pro_id = p.id and s.active) then 'services' end,
    case when not ((p.home_service and p.kind <> 'spa') or (coalesce(trim(p.studio_address), '') <> ''
      and (p.kind = 'spa' or coalesce((select studio_booking_open from public.platform_settings), false)))) then 'place' end,
    case when not (p.hours_confirmed and exists (select 1 from public.working_hours h where h.pro_id = p.id)) then 'hours' end,
    case when coalesce(p.avatar_path, '') = '' then 'photo' end
  ], null)
  from public.pros p where p.id = p_pro
$$;
revoke all on function partner_private.missing_steps(uuid) from public, anon, authenticated;

drop function public.ai_followup_facts(int);
create function public.ai_followup_facts(p_limit int default 200)
returns table (
  pro_id uuid, kind text, created_at timestamptz, since timestamptz,
  has_service boolean, has_place boolean, has_hours boolean, has_photo boolean, has_work boolean,
  balance int, prior int, last_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with ledger as (
    select e.id, e.pro_id, e.created_at,
           sum(e.amount) over (partition by e.pro_id order by e.created_at, e.id) as running
    from public.wallet_entries e
  ),
  owing as (
    -- The first entry below zero after the last time the balance was not.
    select l.pro_id, min(l.created_at) as since
    from ledger l
    where l.running < 0
      and not exists (
        select 1 from ledger k
        where k.pro_id = l.pro_id and k.running >= 0 and (k.created_at, k.id) > (l.created_at, l.id)
      )
    group by l.pro_id
  ),
  candidates as (
    select p.id as pro_id, 'setup'::text as kind, p.created_at, p.created_at as since
    from public.pros p
    where p.review_status = 'draft' and p.review_requested_at is null and not p.published
      and p.suspended_at is null and p.created_at < now() - interval '1 day'
    union all
    select p.id, 'changes', p.created_at, p.reviewed_at
    from public.pros p
    where p.review_status = 'changes_requested' and p.reviewed_at < now() - interval '2 days'
      and p.suspended_at is null
    union all
    select p.id, 'fee', p.created_at, o.since
    from owing o join public.pros p on p.id = o.pro_id
    where o.since < now() - interval '1 day' and p.suspended_at is null
  )
  select c.pro_id, c.kind, c.created_at, c.since,
         not ('services' = any(m.steps)), not ('place' = any(m.steps)),
         not ('hours' = any(m.steps)), not ('photo' = any(m.steps)),
         exists (select 1 from public.works k where k.pro_id = c.pro_id and k.hidden_at is null),
         public.wallet_balance(c.pro_id),
         n.prior, n.last_at
  from candidates c
  cross join lateral (select partner_private.missing_steps(c.pro_id) as steps) m
  cross join lateral (
    select count(*)::int as prior, max(d.created_at) as last_at
    from public.ai_decisions d
    where d.pro_id = c.pro_id and d.subject = 'follow_up' and d.input ->> 'kind' = c.kind
      and (c.kind <> 'changes' or d.created_at > c.since)
  ) n
  order by c.since
  limit greatest(coalesce(p_limit, 200), 0)
$$;

revoke all on function public.ai_followup_facts(int) from public, anon, authenticated;
grant execute on function public.ai_followup_facts(int) to service_role;

-- 4 ---------------------------------------------------------------------------

alter table marketplace_metrics.marketplace_steps drop constraint marketplace_steps_step_check;
alter table marketplace_metrics.marketplace_steps add constraint marketplace_steps_step_check
  check (step in ('service_viewed','opened','slot_chosen','login','confirmation','failed','created'));
create or replace function marketplace_metrics.note_marketplace_step(p_flow uuid, p_step text) returns void
language sql security definer set search_path = '' as $$
  insert into marketplace_metrics.marketplace_steps(flow, step)
  select p_flow, p_step
  where p_flow is not null and p_step in ('service_viewed','opened','slot_chosen','login','confirmation','failed','created')
  on conflict do nothing
$$;

-- 5 ---------------------------------------------------------------------------

create function partner_private.support_growth(p_days int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  since_ts timestamptz := now() - make_interval(days => least(30, greatest(1, coalesce(p_days, 30))));
  stuck jsonb;
begin
  -- Admins only: support seats look people up one at a time, by a number they already have.
  if not public.is_admin() then
    raise exception 'Không có quyền.' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]') into stuck from (
    select p.id, p.display_name as name, a.phone, p.city, p.district, p.kind, p.published, p.created_at,
      u.last_sign_in_at, partner_private.missing_steps(p.id) as missing,
      p.review_status, p.review_note,
      (select count(*) from public.ai_decisions d where d.pro_id = p.id and d.subject = 'follow_up') as reminders
    from public.pros p join public.accounts a on a.id = p.id left join auth.users u on u.id = p.id
    where p.suspended_at is null and (
      (not p.published and p.review_status in ('draft','changes_requested'))
      or (p.published and cardinality(partner_private.missing_steps(p.id)) > 0))
    order by p.created_at desc limit 200
  ) r;
  -- The list shows phone numbers, so opening it is logged like the other lookups.
  perform public.log_admin_action('staff:partners', null, jsonb_build_object('count', jsonb_array_length(stuck)));
  return jsonb_build_object(
    'steps', (select coalesce(jsonb_object_agg(step, n), '{}') from (
      select step, count(*) n from marketplace_metrics.marketplace_steps where created_at >= since_ts group by step) q),
    'visits', (select jsonb_build_object(
        'created', count(*), 'accepted', count(*) filter (where b.confirmed_at is not null),
        'completed', count(*) filter (where b.status = 'completed'),
        'requests', (select count(*) from public.jobs j where j.created_at >= since_ts))
      from public.bookings b where not b.in_cart and b.created_at >= since_ts),
    'partners', (select jsonb_build_object(
        'created', count(*),
        'services', count(*) filter (where not ('services' = any(partner_private.missing_steps(p.id)))),
        'ready', count(*) filter (where cardinality(partner_private.missing_steps(p.id)) = 0),
        'submitted', count(*) filter (where p.review_requested_at is not null),
        'live', count(*) filter (where p.published))
      from public.pros p where p.created_at >= since_ts),
    'live', (select count(*) from public.pros p where p.published and p.suspended_at is null),
    'stuck', stuck);
end $$;
create function public.support_growth(p_days int default 30) returns jsonb
language sql security invoker set search_path = '' as $$
  select partner_private.support_growth(p_days)
$$;
revoke all on function partner_private.support_growth(int), public.support_growth(int) from public, anon;
grant execute on function partner_private.support_growth(int), public.support_growth(int) to authenticated;
