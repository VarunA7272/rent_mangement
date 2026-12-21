-- Fix: gen_random_bytes/digest live in the `extensions` schema on
-- Supabase, so functions using them need it on their search_path.
-- Error was: function gen_random_bytes(integer) does not exist (42883)
-- when calling generate_tenant_link.
alter function public.portal_tenant(text)
  set search_path = public, extensions, pg_temp;
alter function public.generate_tenant_link(uuid)
  set search_path = public, extensions, pg_temp;
