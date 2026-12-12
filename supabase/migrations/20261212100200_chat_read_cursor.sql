-- Keep mark_thread_read(uuid) for installed clients. A newer client acknowledges
-- only through the last message it rendered, even if another insert won the race.
create function public.mark_thread_read_through(p_thread uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  cutoff timestamptz;
begin
  select m.created_at into cutoff
  from public.threads t join public.messages m on m.thread_id = t.id
  where t.id = p_thread and m.id = p_message and me in (t.customer_id, t.pro_id);
  if not found then return; end if;

  update public.messages set read_at = now()
  where thread_id = p_thread and sender_id <> me and read_at is null
    and (created_at, id) <= (cutoff, p_message);

  -- Notifications are coalesced per thread. Keep the notification while
  -- any incoming message is still unread, including a newer timestamp tie.
  update public.notifications set read_at = now()
  where account_id = me and kind = 'message_new' and link = '/tin-nhan/' || p_thread and read_at is null
    and not exists (
      select 1 from public.messages
      where thread_id = p_thread and sender_id <> me and read_at is null
    );
end $$;

revoke all on function public.mark_thread_read_through(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mark_thread_read_through(uuid, uuid) to authenticated;
