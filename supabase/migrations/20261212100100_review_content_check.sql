-- The server-side review job calls this read-only check with service_role.
-- Self-hosted databases may not grant that role EXECUTE by default.
grant execute on function public.banned_content(text) to service_role;
