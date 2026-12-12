\set ON_ERROR_STOP on
begin;

do $$
declare
  customer uuid; staff uuid; admin_id uuid; outsider uuid; artist uuid; addr uuid; booking uuid;
  quote jsonb; args jsonb; invoice jsonb; payment text; amount int; code text; ref text; other_ref text;
  voucher uuid; promo text := 'QATEST-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  base bigint := 4000000000000 + (random()*1000000000)::bigint;
  at_ timestamptz := (((date_trunc('week',now() at time zone 'Asia/Ho_Chi_Minh'))::date + 15) + time '11:00') at time zone 'Asia/Ho_Chi_Minh';
begin
  select id into artist from public.pros where slug='linh-pham';
  insert into auth.users(id,email,raw_user_meta_data)
    values (gen_random_uuid(),gen_random_uuid()||'@test.invalid','{"full_name":"Checkout Test","phone":"0900000012"}') returning id into customer;
  insert into auth.users(id,email) values(gen_random_uuid(),gen_random_uuid()||'@test.invalid') returning id into outsider;
  insert into auth.users(id,email) values(gen_random_uuid(),gen_random_uuid()||'@test.invalid') returning id into admin_id;
  insert into auth.users(id,email) values(gen_random_uuid(),gen_random_uuid()||'@test.invalid') returning id into staff;
  update public.accounts set is_admin=true where id=admin_id;
  insert into partner_private.support_staff(account_id) values(staff);
  insert into public.addresses(account_id,city,district,detail,lat,lng)
    values(customer,'Hà Nội','Đống Đa','Địa chỉ kiểm thử',21.0181,105.829) returning id into addr;

  args := jsonb_build_object('pro',artist,'template','nail-gel','variant','hand','home',true,'address',addr,'startsAt',at_);
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  set local role authenticated;
  begin
    perform public.support_assisted_booking('options',customer,'{"slug":"linh-pham"}');
    assert false,'ordinary account read assisted booking options';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  set local role authenticated;
  assert jsonb_array_length(public.support_assisted_booking('options',customer,'{"slug":"linh-pham"}')->'addresses')=1;
  quote := public.support_assisted_booking('quote',customer,args);
  assert auth.uid()=staff,'quote changed JWT subject';
  args := args||jsonb_build_object('operation',gen_random_uuid(),'total',(quote->>'total')::int,'consent','Khách đồng ý giờ và giá qua điện thoại');
  begin
    perform public.support_assisted_booking('place',customer,args);
    assert false,'placed without consent';
  exception when check_violation then null; end;
  args := args||'{"approved":true}';
  booking := (public.support_assisted_booking('place',customer,args)->>'id')::uuid;
  assert booking=(public.support_assisted_booking('place',customer,args)->>'id')::uuid,'retry created a second booking';
  assert auth.uid()=staff,'booking changed JWT subject';
  reset role;
  assert exists (select 1 from public.bookings where id=booking and customer_id=customer and pro_id=artist and status='pending' and payment_method='cash');
  assert exists (select 1 from public.admin_actions where actor_id=staff and target_id=booking and action='booking_assisted');
  assert (select count(*) from public.notifications where account_id=customer and kind='booking_assisted')=1;

  perform set_config('request.jwt.claim.sub',artist::text,true);
  perform public.confirm_booking(booking);
  perform set_config('request.jwt.claim.sub',customer::text,true);
  assert (public.booking_checkout(booking)->>'canIssue')::boolean=false,'feature enabled by default';
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.admin_booking_money('configure',null,'{"enabled":true,"bin":"970436","account":"1234567890","holder":"CHECKOUT TEST"}');
  perform set_config('request.jwt.claim.sub',customer::text,true);
  set local role authenticated;
  invoice := public.booking_checkout(booking,'issue')->'invoice';
  assert invoice=public.booking_checkout(booking,'issue')->'invoice','created a second open invoice';
  amount := (invoice->>'amount')::int;
  code := invoice->>'memo';
  assert amount=(quote->>'total')::int;
  reset role;
  assert (select paid_at is null and payment_method='cash' from public.bookings where id=booking),'issuance marked payment as paid';
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  set local role authenticated;
  begin
    perform public.booking_checkout(booking);
    assert false,'stranger read checkout';
  exception when insufficient_privilege then null; end;
  assert not has_function_privilege('authenticated','public.record_marketplace_transfer(text,text,integer,text,text[],text,text,text)','execute');
  reset role;

  ref := 'sepay:'||base::text;
  other_ref := 'sepay:'||(base+1)::text;
  set local role service_role;
  payment := public.record_marketplace_transfer(ref,'PAY '||code,amount,null,'{}','9999999999','',null);
  assert payment='other_account',payment;
  payment := public.record_marketplace_transfer(other_ref,'PAY '||code,amount-1,null,'{}','1234567890','',null);
  assert payment='unmatched',payment;
  payment := public.record_marketplace_transfer(ref,'PAY '||code,amount,null,'{}','1234567890','',null);
  assert payment='credited',payment;
  payment := public.record_marketplace_transfer(ref,'PAY '||code,amount,null,'{}','1234567890','',null);
  assert payment='duplicate',payment;
  reset role;
  assert (select paid_at is not null and payment_method='online' from public.bookings where id=booking),'bank receipt not attached';
  assert not exists(select 1 from public.wallet_entries where wallet_entries.ref='sepay:'||base::text),'payment also credited to wallet';

  perform set_config('request.jwt.claim.sub',customer::text,true);
  perform public.request_reschedule(booking,at_+interval '3 hours');
  begin
    perform public.request_reschedule(booking,at_+interval '4 hours');
    assert false,'overwrote an unanswered offer';
  exception when check_violation then null; end;
  perform public.cancel_booking(booking,'Khách cần dời lịch');
  perform set_config('request.jwt.claim.sub',artist::text,true);
  begin
    perform public.respond_reschedule(booking,true);
    assert false,'accepted stale reschedule after cancellation';
  exception when check_violation then null; end;
  assert (select starts_at=at_ from public.bookings where id=booking);
  perform set_config('request.jwt.claim.sub',customer::text,true);
  assert (public.booking_checkout(booking)->>'refundDue')::boolean;
  perform public.request_booking_cashout(booking,'TEST BANK','0987654321','CHECKOUT TEST');
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.admin_booking_money('reserve',booking);
  perform public.admin_booking_money('sent',booking,jsonb_build_object('reference','TEST-'||base::text));
  perform public.admin_booking_money('sent',booking,jsonb_build_object('reference','TEST-'||base::text));
  assert (select refunded_amount=amount from public.bookings where id=booking),'refund not recorded';
  assert (select count(*) from public.notifications where account_id=customer and kind='booking_cashout')=1;
  perform public.admin_voucher_campaign('create',jsonb_build_object('code',promo,'title','QA promo','amount',20000,'minTotal',100000,'limit',1,'endsAt',now()+interval '1 day'));
  perform set_config('request.jwt.claim.sub',customer::text,true);
  set local role authenticated;
  begin
    perform public.claim_campaign_voucher(promo);
    assert false,'campaign issued a voucher before activation';
  exception when check_violation then null; end;
  begin
    perform public.admin_voucher_campaign('resume',jsonb_build_object('code',promo));
    assert false,'customer activated the campaign';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.admin_voucher_campaign('resume',jsonb_build_object('code',promo));
  perform set_config('request.jwt.claim.sub',customer::text,true);
  voucher := public.claim_campaign_voucher(lower(promo));
  assert voucher=public.claim_campaign_voucher(promo),'campaign retry consumed another voucher';
  assert (select v.amount=20000 and v.source='admin' from public.vouchers v where v.id=voucher and v.account_id=customer);
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  begin
    perform public.claim_campaign_voucher(promo);
    assert false,'campaign issued more vouchers than the cap';
  exception when check_violation then null; end;
  -- Exercise the whole cart and the artist side of settlement in the same rollback.
  declare
    items jsonb := '[{"template":"nail-removal","variant":"remove","quantity":1},{"template":"nail-gel","variant":"hand","quantity":1}]';
    before_summary jsonb; after_summary jsonb; exported jsonb; ticket jsonb; line uuid; report uuid; full_value uuid; net int; new_ref text := 'sepay:'||(base+2)::text;
    late_ref text := 'sepay:'||(base+3)::text;
  begin
    perform set_config('request.jwt.claim.sub',customer::text,true);
    at_ := at_ + interval '1 day';
    quote := public.cart_quote(artist,items,at_,true,addr);
    booking := public.create_cart_booking_once(gen_random_uuid(),artist,items,at_,true,addr,'','cash',(quote->>'total')::int,'{}');
    select id into strict line from public.bookings where parent_booking_id=booking and in_cart;
    begin
      update public.bookings set confirm_by=now()-interval '1 minute' where id in (booking,line);
      perform public.expire_stale_bookings();
      assert (select status='expired' from public.bookings where id=booking);
      assert (select status='cancelled' from public.bookings where id=line);
      raise exception 'restore pending fixture' using errcode='P1234';
    exception when sqlstate 'P1234' then null; end;
    perform set_config('request.jwt.claim.sub',artist::text,true);
    perform public.confirm_booking(booking);
    assert (public.booking_checkout(booking)->>'watchQr')::boolean;
    perform set_config('request.jwt.claim.sub',customer::text,true);
    insert into public.vouchers(account_id,amount,expires_at,source)
      values(customer,(quote->>'total')::int + 10000,now()+interval '1 day','admin') returning id into full_value;
    begin
      perform public.apply_voucher(line,full_value);
      assert false,'voucher applied to a child line';
    exception when check_violation then null; end;
    perform public.apply_voucher(booking,full_value);
    assert (select discount=(quote->>'total')::int from public.bookings where id=booking),'discount capped at first service';
    assert not (public.booking_checkout(booking)->>'canIssue')::boolean,'zero balance offered a QR';
    perform public.remove_voucher(booking);
    perform public.apply_voucher(booking,voucher);
    invoice := public.booking_checkout(booking,'issue')->'invoice';
    amount := (invoice->>'amount')::int;
    assert amount=(quote->>'total')::int-20000,'incorrect voucher or cart amount';
    begin
      perform public.remove_voucher(booking);
      assert false,'invoice changed after issue';
    exception when check_violation then null; end;
    update partner_private.booking_invoices set expires_at=now()-interval '1 minute' where booking_id=booking;
    assert not (public.booking_checkout(booking)->'invoice'->>'payable')::boolean;
    assert public.record_marketplace_transfer(late_ref,invoice->>'memo',amount,null,'{}','1234567890','','')='unmatched';
    assert exists(select from public.unmatched_transfers t where t.ref=late_ref);
    assert (select paid_at is null from public.bookings where id=booking);
    perform public.booking_checkout(booking,'cancel');
    assert public.booking_checkout(booking)->'invoice'='null'::jsonb;
    code := public.booking_checkout(booking,'issue')->'invoice'->>'memo';
    assert code<>invoice->>'memo';
    assert public.record_marketplace_transfer(new_ref,code,amount,null,'{}','1234567890','','')='credited';
    assert public.record_marketplace_transfer(new_ref,code,amount,null,'{}','1234567890','','')='duplicate';
    perform set_config('request.jwt.claim.sub',admin_id::text,true);
    set local role authenticated;
    begin
      perform public.admin_cancel_booking(line,'Không cho huỷ dịch vụ riêng');
      assert false,'admin cancelled a paid cart line';
    exception when check_violation then null; end;
    -- Isolate an alternative valid outcome and roll it back before testing completion.
    begin
      perform public.admin_cancel_booking(booking,'Khách hủy cả lịch sau khi trả QR');
      perform set_config('request.jwt.claim.sub',customer::text,true);
      perform public.request_booking_cashout(booking,'TEST BANK','0987654321','CHECKOUT TEST');
      perform set_config('request.jwt.claim.sub',admin_id::text,true);
      perform public.admin_booking_money('reserve',booking);
      perform public.admin_booking_money('sent',booking,jsonb_build_object('reference','REFUND-'||base::text));
      reset role;
      assert (select refunded_amount=amount and discount=0 from public.bookings where id=booking);
      assert (select status='cancelled' from public.bookings where id=line);
      assert not exists(select from public.wallet_entries w where w.booking_id in (booking,line) and w.kind='commission');
      raise exception 'restore paid fixture' using errcode='P1234';
    exception when sqlstate 'P1234' then null; end;
    assert exists(select from jsonb_array_elements(public.desk_operations('ledger',jsonb_build_object('q',booking))) r
      where (r->>'amount')::int=amount and (r->>'due')::int=amount);
    perform public.desk_operations('team',jsonb_build_object('id',staff,'filter','dispatch'));
    perform set_config('request.jwt.claim.sub',staff::text,true);
    perform public.desk_operations('dispatch','{}');
    assert jsonb_array_length(public.desk_operations('find',jsonb_build_object('q',booking)))=1;
    ticket:=public.desk_operations('save',jsonb_build_object('customer',customer,'owner',staff,'filter','new','note','Test'));
    assert (public.desk_operations('cases',jsonb_build_object('filter','mine'))->'items'->0->>'id')=ticket->>'id';
    begin
      perform public.desk_operations('save',ticket||jsonb_build_object('version',2,'owner',staff,'filter','done','note','Test'));
      assert false,'stale edit overwrote case';
    exception when check_violation then null; end;
    begin
      perform public.desk_operations('team',jsonb_build_object('id',staff,'filter','finance'));
      assert false,'staff changed role';
    exception when insufficient_privilege then null; end;
    begin
      perform public.desk_operations('ledger','{}');
      assert false,'dispatch read ledger';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',admin_id::text,true);
    perform public.desk_operations('team',jsonb_build_object('id',staff,'filter','finance'));
    perform set_config('request.jwt.claim.sub',staff::text,true);
    perform public.desk_operations('ledger','{}');
    begin
      perform public.support_desk(null,'recent');
      assert false,'finance read customer notes';
    exception when insufficient_privilege then null; end;
    reset role;

    perform set_config('request.jwt.claim.sub',artist::text,true);
    update public.bookings set starts_at=starts_at+(now()-at_)-interval '2 hours' where id in (booking,line);
    perform public.start_booking(booking);
    perform set_config('request.jwt.claim.sub',admin_id::text,true);
    set local role authenticated;
    begin
      perform public.admin_complete_booking(line,'Không cho đóng riêng');
      assert false,'admin completed a single service';
    exception when check_violation then null; end;
    before_summary:=public.admin_finance_summary(current_date-2,current_date+2);
    reset role;
    assert not exists(select from public.wallet_entries w where w.booking_id=line and w.kind='commission');
    perform set_config('request.jwt.claim.sub',artist::text,true);
    perform public.complete_booking(booking);
    perform set_config('request.jwt.claim.sub',admin_id::text,true);
    set local role authenticated;
    after_summary:=public.admin_finance_summary(current_date-2,current_date+2);
    assert (after_summary->>'completed')::int-(before_summary->>'completed')::int=1;
    assert (after_summary->>'gmv')::int-(before_summary->>'gmv')::int=(quote->>'total')::int;
    assert (after_summary->>'discounts')::int-(before_summary->>'discounts')::int=20000;
    exported:=public.desk_operations('export',jsonb_build_object('from',current_date-2,'to',current_date+2));
    assert (select count(*)=2 and bool_and(r->>'payment_method'='online') and sum((r->>'due')::int)=amount
       and sum((r->>'received')::int)=amount from jsonb_array_elements(exported) r where r->>'visit_id'=booking::text);
    assert jsonb_array_length(public.desk_operations('visits',jsonb_build_object('q',booking,'filter','all')))=1;
    perform public.desk_operations('insights','{}');
    reset role;
    perform set_config('request.jwt.claim.sub',artist::text,true);
    assert public.booking_checkout(booking)->>'payoutState'='hold';
    begin
      perform public.request_booking_cashout(booking);
      assert false,'artist withdrew before the hold elapsed';
    exception when check_violation then null; end;
    update public.bookings set completed_at=now()-interval '25 hours' where id=booking;
    delete from public.pro_payout where pro_id=artist;
    assert public.booking_checkout(booking)->>'payoutState'='bank';
    insert into public.pro_payout(pro_id,bank_name,account_number,account_holder) values(artist,'TEST BANK','1234567890','TEST ARTIST');
    insert into public.reports(reporter_id,target_account_id,booking_id,reason) values(customer,artist,line,'quality') returning id into report;
    assert public.booking_checkout(booking)->>'payoutState'='review';
    begin
      perform public.request_booking_cashout(booking);
      assert false,'artist withdrew despite a dispute on a cart line';
    exception when check_violation then null; end;
    update public.reports set status='resolved' where id=report;
    assert public.booking_checkout(booking)->>'payoutState'='ready';
    perform public.request_booking_cashout(booking);
    perform public.request_booking_cashout(booking);
    assert (public.booking_checkout(booking)->'cashout'->>'amount')::int=amount;
    perform set_config('request.jwt.claim.sub',admin_id::text,true);
    update public.reports set status='reviewing' where id=report;
    begin
      perform public.admin_booking_money('reserve',booking);
      assert false,'admin reserved cashout despite an active dispute';
    exception when check_violation then null; end;
    update public.reports set status='resolved' where id=report;
    perform public.admin_booking_money('reserve',booking);
    perform public.admin_booking_money('sent',booking,jsonb_build_object('reference','CART-'||base::text));
    select amount_paid+wallet_delta into net
    from (select c.amount amount_paid from partner_private.booking_cashouts c where c.booking_id=booking and c.state='sent') paid
    cross join (select sum(w.amount) wallet_delta from public.wallet_entries w where w.booking_id in (booking,line) and w.kind in ('commission','voucher')) entries;
    assert net=(quote->>'payout')::int,format('artist net mismatch: %s vs %s',net,quote->>'payout');
    raise notice 'PASS cart total %, QR %, wallet delta %, net %',quote->>'total',amount,net-amount,net;
  end;
  raise notice 'PASS campaign activation, authority, cap and duplicate redemption';
  raise notice 'PASS assisted booking consent and retry, QR identity and idempotency, cancelled booking refund';
end $$;
rollback;
