create or replace function public.super_admin_email() returns text
language sql immutable set search_path to '' as $$ select null::text $$;
