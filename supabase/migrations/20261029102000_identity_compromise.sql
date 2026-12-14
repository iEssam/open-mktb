create function public.rotate_account_identity(expected_identity text, identity_public text, recovery_public text,
  recovery_signature text, recovery_wrapped text, current_device uuid, device_signature text, device_wrapped text)
returns void language plpgsql security definer set search_path='' as $$
declare who uuid:=(select auth.uid()); current_key text;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  select identity_public_key into current_key from public.user_keys where user_id=who for update;
  if current_key is distinct from expected_identity then raise exception 'identity changed concurrently'; end if;
  if not exists(select 1 from public.user_devices where device_id=current_device and user_id=who and status='active') then
    raise exception 'active current device required';
  end if;
  if identity_public is null or recovery_wrapped is null or device_signature is null or device_wrapped is null
    or recovery_signature is null or recovery_public is distinct from (select recovery_public_key from public.user_keys where user_id=who) then
    raise exception 'invalid identity transition';
  end if;
  update public.user_devices set status='revoked' where user_id=who and device_id<>current_device and status<>'revoked';
  delete from public.project_key_grants where recipient_user_id=who or granted_by=who;
  update public.projects set rotation_required=true where encrypted and id in(select project_id from public.project_members where user_id=who);
  update public.user_keys set identity_public_key=identity_public, recovery_signature=rotate_account_identity.recovery_signature where user_id=who;
  update public.user_recovery set wrapped_identity=recovery_wrapped where user_id=who;
  update public.user_devices set signature=device_signature,wrapped_identity=device_wrapped where device_id=current_device and user_id=who;
end $$;
revoke all on function public.rotate_account_identity(text,text,text,text,text,uuid,text,text) from public,anon;
grant execute on function public.rotate_account_identity(text,text,text,text,text,uuid,text,text) to authenticated;
