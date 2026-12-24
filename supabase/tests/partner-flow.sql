-- Run in a transaction against local demo fixtures, then rollback.
do $$
declare pro uuid; customer uuid; fresh uuid; addr uuid; bid uuid; job uuid; q jsonb; original jsonb; s text; at timestamptz;
  unit int; why text; before_price int; multi uuid; follow uuid; session_id uuid; count_before int; budget_job uuid;
begin
  assert (select count(*)=155 and bool_and(cardinality(price_tiers) in (1,3)) from public.service_variants), 'every variant has three prices or one shared price';
  assert public.service_duration_min('photo-yearbook-group','half',5)=180, 'group photo blocks three hours total';
  assert public.service_duration_min('photo-yearbook-group','half',3) is null, 'minimum group size enforced';
  assert public.service_duration_min('makeup-photo','group3',3)=135, 'makeup remains sequential per person';
  assert (select sessions=2 and duration_min=180 from public.service_variants where template_id='makeup-bridal' and id='two'), 'bridal has two appointments';
  assert (select bool_and(v.deliverable is not null and v.revisions=1) from public.service_variants v join public.service_templates t on t.id=v.template_id where t.category in('photophone','camera','product-photo','short-video')), 'photo output and revisions specified';
  select id into pro from public.pros where slug='linh-pham';
  select id into customer from public.accounts where full_name='Ngọc Hân';
  select id into fresh from public.accounts where full_name='Thảo Vy';
  select id into addr from public.addresses where account_id=customer limit 1;
  assert pro is not null and customer is not null and fresh is not null and addr is not null, 'demo fixtures present';
  -- Isolate only the synthetic partner fixture inside the caller's transaction.
  delete from public.bookings where pro_id=pro and status in('pending','confirmed','in_progress');
  at:=(((current_date+14)+(8-extract(isodow from current_date+14)::int)%7)+time '10:00') at time zone public.app_timezone();
  perform set_config('request.jwt.claim.sub',pro::text,true);
  perform public.confirm_partner_hours((select jsonb_agg(jsonb_build_object('weekday',d,'startMin',540,'endMin',1140)) from generate_series(1,6)d));
  select price into unit from public.pro_service_prices where pro_id=pro and template_id='nail-extension' and variant_id='tips';
  before_price:=unit;
  begin
    perform public.save_pro_service('nail-extension','{"tips":155000}',true);
    assert false, 'invalid tier accepted';
  exception when check_violation then null; end;
  assert (select price=before_price from public.pro_service_prices where pro_id=pro and template_id='nail-extension' and variant_id='tips'), 'invalid save preserved old price';
  perform set_config('request.jwt.claim.sub',customer::text,true);
  q:=public.booking_quote(pro,'nail-extension','tips',at,true,addr,1);
  begin
    perform public.create_booking_checked(pro,'nail-extension','tips',at,true,addr,1,'','cash',(q->>'total')::int+5000,unit,'{}');
    assert false, 'unapproved total accepted';
  exception when check_violation then null; end;
  bid:=public.create_booking_checked(pro,'nail-extension','tips',at,true,addr,1,'','cash',(q->>'total')::int,unit,'{}');
  select service_contract into original from public.bookings where id=bid;
  assert original->>'tierLabel' is not null and original->>'version'='2', 'booking contract captured';
  update public.bookings set service_contract='{}' where id=bid;
  assert (select service_contract=original from public.bookings where id=bid), 'contract immutable';
  job:=public.post_job_checked('nail-extension','tips',at+interval '1 day',true,addr,1,'','cash',unit,unit+100000);
  perform set_config('request.jwt.claim.sub',pro::text,true);
  select public.job_problem(pro,j) into why from public.jobs j where id=job;
  assert why is null, format('matching partner eligible: %s',why);
  -- Force a travel fee without relying on the fixture's current district.
  perform set_config('app.system_write','on',true);
  update public.addresses set lat=21.0288,lng=105.8525 where id=addr;
  perform set_config('app.system_write','off',true);
  perform set_config('request.jwt.claim.sub',customer::text,true);
  budget_job:=public.post_job_checked('nail-extension','tips',at+interval '2 days',true,addr,1,'','cash',unit,unit);
  perform set_config('request.jwt.claim.sub',pro::text,true);
  select public.job_problem(pro,j) into why from public.jobs j where id=budget_job;
  assert why like 'Tổng tiền vượt%',format('fee above approved cap refused: %s',why);
  -- Listed above the order's level: refused. At or below it: told, and paid the order's level.
  perform public.save_pro_service('nail-extension',jsonb_build_object('tips',(select max(t) from public.service_variants v,unnest(v.price_tiers) t where v.template_id='nail-extension' and v.id='tips')),true);
  update public.jobs set price=(select min(t) from public.service_variants v,unnest(v.price_tiers) t where v.template_id='nail-extension' and v.id='tips') where id=job;
  select public.job_problem(pro,j) into why from public.jobs j where id=job;
  assert why like 'Mức giá khách chọn thấp hơn%', format('a partner above the order''s level refused: %s',why);
  update public.jobs set price=unit where id=job;
  perform public.save_pro_service('nail-extension',jsonb_build_object('tips',(select min(t) from public.service_variants v,unnest(v.price_tiers) t where v.template_id='nail-extension' and v.id='tips')),true);
  select public.job_problem(pro,j) into why from public.jobs j where id=job;
  assert why is null, format('a partner below the order''s level may take it: %s',why);
  -- A second order for the same service and time is refused; a direct booking closes the first.
  perform set_config('request.jwt.claim.sub',customer::text,true);
  begin
    perform public.post_job_checked('nail-extension','tips',at+interval '1 day',true,addr,1,'','cash',unit,unit+100000);
    assert false, 'a second order for the same service and time';
  exception when check_violation then null; end;
  q:=public.booking_quote(pro,'nail-extension','tips',at+interval '1 day',true,addr,1);
  perform public.create_booking_checked(pro,'nail-extension','tips',at+interval '1 day',true,addr,1,'','cash',(q->>'total')::int,(q->>'unitPrice')::int,'{}');
  assert (select status='closed' from public.jobs where id=job), 'a direct booking closes the waiting order';
  perform set_config('request.jwt.claim.sub',pro::text,true);
  perform public.save_pro_service('nail-extension',jsonb_build_object('tips',unit),true);
  -- One package reserves both appointments atomically and retains travel buffers.
  perform set_config('app.system_write','on',true);
  update public.pros set categories=array['nail','makeup','lash-brow']::public.category_id[],studio_address='Studio test' where id=pro;
  perform set_config('app.system_write','off',true);
  perform public.save_pro_service('makeup-bridal','{"two":2300000,"engagement":1000000}',true,
    '{"engagement":"  Mi giả cao cấp, dặm lại 1 lần trong lễ  ","two":""}');
  assert (select note='Mi giả cao cấp, dặm lại 1 lần trong lễ' from public.pro_service_prices where pro_id=pro and template_id='makeup-bridal' and variant_id='engagement'), 'package note saved and trimmed';
  assert (select note is null from public.pro_service_prices where pro_id=pro and template_id='makeup-bridal' and variant_id='two'), 'an empty package note means none';
  -- An app without notes (p_notes left out) keeps the ones already saved.
  perform public.save_pro_service('makeup-bridal','{"two":2300000,"engagement":1000000}',true);
  assert (select note is not null from public.pro_service_prices where pro_id=pro and template_id='makeup-bridal' and variant_id='engagement'), 'saving without notes keeps them';
  begin
    perform public.save_pro_service('makeup-bridal','{"engagement":1000000}',true,'{"engagement":"Gọi 0987 654 321 để tư vấn"}');
    assert false, 'a phone number in a package note was accepted';
  exception when check_violation then null; end;
  begin
    perform public.save_pro_service('makeup-bridal','{"engagement":1000000}',true,'{"engagement":"Xem mẫu tại fb.com/abc"}');
    assert false, 'a link in a package note was accepted';
  exception when check_violation then null; end;
  begin
    perform public.save_pro_service('makeup-bridal','{"engagement":1000000}',true,jsonb_build_object('engagement',repeat('a',301)));
    assert false, 'a package note over 300 characters was accepted';
  exception when check_violation then null; end;
  assert (select partner_private.partner_setup()->'services' @> '[{"template_id":"makeup-bridal","notes":{"engagement":"Mi giả cao cấp, dặm lại 1 lần trong lễ"}}]'), 'partner setup carries the notes';
  perform public.save_pro_service('brow-tattoo','{"powder":1300000}',true);
  perform set_config('request.jwt.claim.sub',customer::text,true);
  q:=public.booking_quote(pro,'makeup-bridal','two',at+interval '7 days',true,addr,1);
  select count(*) into count_before from public.bookings where pro_id=pro;
  begin
    perform public.create_booking_checked(pro,'makeup-bridal','two',at+interval '7 days',true,addr,1,'','cash',(q->>'total')::int,2300000,array[at+interval '7 days 1 hour']);
    assert false,'overlapping sessions accepted';
  exception when check_violation then null; end;
  assert (select count(*) from public.bookings where pro_id=pro)=count_before,'failed second session rolls back primary booking';
  multi:=public.create_booking_checked(pro,'makeup-bridal','two',at+interval '7 days',true,addr,1,'','cash',(q->>'total')::int,2300000,array[at+interval '8 days']);
  assert (select count(*)=1 from public.booking_sessions where booking_id=multi and confirmed),'second session reserved';
  why:=public.availability_problem(pro,'makeup-bridal','engagement',1,at+interval '8 days',true,(select lat from public.addresses where id=addr),(select lng from public.addresses where id=addr));
  assert why like 'Khung giờ trùng một buổi%',format('other bookings respect secondary session: %s',why);
  perform set_config('request.jwt.claim.sub',pro::text,true);
  perform public.confirm_booking(multi);
  begin
    perform public.complete_booking(multi);
    assert false,'multi-session package finished before the second session';
  exception when check_violation then null; when raise_exception then null; end;
  -- New standalone studio visits are closed, even when the client bypasses the UI.
  perform set_config('request.jwt.claim.sub',customer::text,true);
  q:=public.booking_quote(pro,'makeup-bridal','engagement',at+interval '10 days',false,null,1);
  begin
    perform public.create_booking_checked(pro,'makeup-bridal','engagement',at+interval '10 days',false,null,1,'','cash',(q->>'total')::int,1000000,'{}');
    assert false,'new studio booking accepted';
  exception when check_violation then
    assert sqlerrm like '%studio chưa mở%',format('studio booking failed for another reason: %s',sqlerrm);
  end;
  -- A tattoo follow-up on a historical studio appointment remains supported.
  -- Temporarily suspend only the launch gate while constructing this pre-launch
  -- fixture; the caller rolls the entire test transaction back.
  alter table public.bookings disable trigger aaa_travelling_freelancer_booking;
  -- A tattoo follow-up has no extra charge, requires the other party, and is once only.
  perform set_config('request.jwt.claim.sub',customer::text,true);
  q:=public.booking_quote(pro,'brow-tattoo','powder',at+interval '9 days',false,null,1);
  follow:=public.create_booking_checked(pro,'brow-tattoo','powder',at+interval '9 days',false,null,1,'','cash',(q->>'total')::int,1300000,'{}');
  alter table public.bookings enable trigger aaa_travelling_freelancer_booking;
  perform set_config('app.system_write','on',true);
  update public.bookings set starts_at=at-interval '21 days',status='completed',completed_at=at-interval '21 days' where id=follow;
  perform set_config('app.system_write','off',true);
  perform public.propose_followup(follow,at+interval '3 days');
  select id into session_id from public.booking_sessions where booking_id=follow;
  begin perform public.confirm_followup(session_id); assert false,'proposal confirmed by its author'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',fresh::text,true);
  begin perform public.confirm_followup(session_id); assert false,'unrelated user confirmed session'; exception when insufficient_privilege then null; end;
  set local role authenticated;
  assert not exists(select 1 from public.booking_sessions where booking_id=follow),'unrelated user read sessions';
  reset role;
  perform set_config('request.jwt.claim.sub',pro::text,true);
  perform public.confirm_followup(session_id);
  assert (select confirmed from public.booking_sessions where id=session_id),'other participant confirmed follow-up';
  assert (select total=(q->>'total')::int from public.bookings where id=follow),'follow-up did not charge again';
  update public.booking_sessions set starts_at=at-interval '21 days' where id=session_id;
  begin perform public.propose_followup(follow,at+interval '4 days'); assert false,'used follow-up reused'; exception when raise_exception then null; end;
  perform set_config('request.jwt.claim.sub',fresh::text,true);
  s:=public.create_partner('Thợ nail mới','Hà Nội','Ba Đình',array['nail']::public.category_id[]);
  assert s is not null, 'native partner RPC works';
  assert not exists(select 1 from public.working_hours where pro_id=fresh), 'no automatic working hours';
  assert (select not published and not accepting_jobs and not hours_confirmed from public.pros where id=fresh), 'new partner remains a paused draft';
  begin perform public.submit_partner_profile(false); assert false, 'missing consent accepted'; exception when raise_exception then null; end;
  -- From sign-up to review: the reminders, the staff list and the button agree on what is missing.
  assert (select home_service from public.pros where id=fresh), 'a freelancer starts with home service on';
  assert partner_private.missing_steps(fresh)=array['services','hours','photo'], format('new draft misses %s',partner_private.missing_steps(fresh));
  perform public.save_pro_service(p_template=>'nail-gel',p_prices=>(select jsonb_build_object(v.id,v.price_tiers[1]) from public.service_variants v where v.template_id='nail-gel' limit 1),p_active=>true);
  perform public.confirm_partner_hours('[{"weekday":1,"startMin":540,"endMin":1140}]');
  assert partner_private.missing_steps(fresh)=array['photo'], format('draft misses %s',partner_private.missing_steps(fresh));
  begin perform public.submit_partner_profile(true); assert false,'sent without any photo'; exception when check_violation then null; end;
  perform public.save_partner_profile(jsonb_build_object('avatarPath',fresh||'/avatar.jpg'));
  assert partner_private.missing_steps(fresh)='{}', 'a profile photo completes the draft';
  begin perform public.support_growth(30); assert false,'a partner read the staff list'; exception when insufficient_privilege then null; end;
  perform public.submit_partner_profile(true);
  assert (select review_status='pending' and not published from public.pros where id=fresh), 'a profile photo is enough to ask for review, not to go live';
  -- The funnel: known steps only, once per visit.
  perform public.note_marketplace_step('00000000-0000-4000-8000-00000000f001','service_viewed');
  perform public.note_marketplace_step('00000000-0000-4000-8000-00000000f001','service_viewed');
  perform public.note_marketplace_step('00000000-0000-4000-8000-00000000f001','login');
  perform public.note_marketplace_step('00000000-0000-4000-8000-00000000f001','anything');
  assert (select count(*) from marketplace_metrics.marketplace_steps where flow='00000000-0000-4000-8000-00000000f001')=2, 'funnel steps are wrong';
  perform set_config('app.system_write','on',true);
  perform set_config('request.jwt.claim.sub','',true);
  update public.pros set review_status='draft',review_requested_at=null,avatar_path=null where id=fresh;
  update public.accounts set is_admin=true where id=customer;
  perform set_config('app.system_write','',true);
  perform set_config('request.jwt.claim.sub',customer::text,true);
  assert exists(select 1 from jsonb_array_elements(public.support_growth(30)->'stuck') x
    where x->>'id'=fresh::text and x->'missing'='["photo"]'), 'the staff list does not show the stuck partner';
  assert exists(select 1 from public.admin_actions where actor_id=customer and action='staff:partners'), 'opening the list was not logged';
  -- A person can approve a profile that has a face and no work photos, and not one with neither.
  begin perform public.admin_decide_profile(fresh,'approved',''); assert false,'approved without any photo'; exception when check_violation then null; end;
  perform set_config('app.system_write','on',true);
  update public.pros set avatar_path=fresh||'/avatar.jpg',review_status='pending',review_requested_at=now() where id=fresh;
  perform set_config('app.system_write','',true);
  perform public.admin_decide_profile(fresh,'approved','');
  assert (select published and accepting_jobs and review_status='approved' from public.pros where id=fresh), 'a complete profile could not be approved';
  perform set_config('request.jwt.claim.sub','',true);
  update public.accounts set is_admin=false where id=customer;
  raise notice 'PARTNER FLOW RULES PASS';
end $$;
