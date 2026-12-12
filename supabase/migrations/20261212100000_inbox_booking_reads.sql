-- The cart trigger looks up child services whenever a parent changes state,
-- even for single-service bookings. Only children need an index entry.
create index bookings_parent_idx on public.bookings (parent_booking_id)
  where parent_booking_id is not null;

-- Both unread counts and mark_thread_read filter by thread, read_at and
-- sender. The existing (thread_id, created_at) index serves the preview.
create index messages_unread_thread_idx on public.messages (thread_id, sender_id)
  where read_at is null;

-- is_admin is STABLE and depends only on the caller. As with auth.uid(),
-- evaluate it once per statement instead of re-reading accounts per row.
-- Keep the party checks intact, including the narrower policy on messages.
alter policy "thread parties" on public.threads using (
  customer_id = (select auth.uid()) or pro_id = (select auth.uid()) or (select public.is_admin())
);
alter policy "booking parties" on public.bookings using (
  customer_id = (select auth.uid()) or pro_id = (select auth.uid()) or (select public.is_admin())
);
