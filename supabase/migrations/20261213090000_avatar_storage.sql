-- Profile photos as files instead of base64 inside profiles.avatar.
--
-- A photo lives in the private "avatars" bucket at '<owner user id>/<sha-256 of the bytes>'; profiles.avatar keeps
-- only that hash ("photoKey"). The app serves it from /api/avatar/<user>?v=<hash> with the viewer's session, so
-- reading a photo is exactly as private as reading the profile it belongs to: Storage's row-level security below
-- applies the same rule as the profiles "tenant_directory" policy, private.shared_workspace(owner).
-- Only the owner may write, replace or delete their own photos.

-- The owner encoded in an object path, or null when the path is not '<uuid>/<sha-256 hex>'.
create function private.avatar_owner(object_name text) returns uuid
language sql immutable set search_path to '' as $$
  select case when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64}$'
    then split_part(object_name, '/', 1)::uuid end
$$;
revoke all on function private.avatar_owner(text) from public, anon;
grant execute on function private.avatar_owner(text) to authenticated, service_role;

-- Storage is Supabase's; plain Postgres (the local test databases) may not have it.
do $$
begin
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise notice 'storage schema not installed: avatars bucket and policies skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', false, 102400, array['image/webp', 'image/png', 'image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute $p$create policy "avatars: read in shared workspaces" on storage.objects for select to authenticated
    using (bucket_id = 'avatars' and private.shared_workspace(private.avatar_owner(name)))$p$;
  execute $p$create policy "avatars: owner uploads" on storage.objects for insert to authenticated
    with check (bucket_id = 'avatars' and private.avatar_owner(name) = (select auth.uid()) and (select private.is_active_account()))$p$;
  execute $p$create policy "avatars: owner replaces" on storage.objects for update to authenticated
    using (bucket_id = 'avatars' and private.avatar_owner(name) = (select auth.uid()))
    with check (bucket_id = 'avatars' and private.avatar_owner(name) = (select auth.uid()) and (select private.is_active_account()))$p$;
  execute $p$create policy "avatars: owner deletes" on storage.objects for delete to authenticated
    using (bucket_id = 'avatars' and private.avatar_owner(name) = (select auth.uid()))$p$;
end $$;
