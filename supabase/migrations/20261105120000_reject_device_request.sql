
create or replace function private.device_tombstone() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    -- A request that was never approved holds no trust and no keys, and is absent from the signed directory.
    if old.status='pending' then return old; end if;
    if exists(select 1 from public.profiles where id=old.user_id) then
      raise exception 'revoke devices; device identities cannot be deleted';
    end if;
    return old;
  end if;
  if new.status='revoked' and old.status<>'revoked' then
    delete from public.project_key_grants where recipient_user_id=old.user_id and recipient_device_id=old.device_id::text;
    update public.projects set rotation_required=true where encrypted and id in
      (select project_id from public.project_members where user_id=old.user_id);
  end if;
  return new;
end $$;
revoke all on function private.device_tombstone() from public,anon,authenticated;

create function public.reject_device_request(p_device uuid) returns text
language plpgsql security definer set search_path='' as $$
declare who uuid := auth.uid(); req public.user_devices;
begin
  if who is null or p_device is null then raise exception 'not allowed'; end if;
  if not exists(select 1 from public.profiles p where p.id=who and p.active) then raise exception 'active account required'; end if;
  -- Same lock order as commit_device_directory_verified (profile, then user_keys): an approval and a rejection of the
  -- same request run one after the other, never interleaved.
  perform 1 from public.profiles where id=who for update;
  perform 1 from public.user_keys where user_id=who for update;
  -- Only the caller's own row is read or locked. Someone else's device and a missing one look the same.
  select * into req from public.user_devices where device_id=p_device and user_id=who for update;
  if not found then return 'gone'; end if;
  -- Approved or revoked first: those follow the revocation rules, never this path.
  if req.status<>'pending' then return req.status; end if;
  -- Belt and braces: never delete a device the signed directory names, whatever its row says.
  if exists(select 1 from public.user_keys k, jsonb_array_elements(coalesce(k.directory->'devices','[]'::jsonb)) x
            where k.user_id=who and x->>'id'=p_device::text) then
    raise exception 'listed devices are revoked, not rejected';
  end if;
  delete from public.user_devices where device_id=p_device and user_id=who and status='pending';
  return 'rejected';
end $$;
revoke all on function public.reject_device_request(uuid) from public,anon,authenticated,service_role;
grant execute on function public.reject_device_request(uuid) to authenticated;
