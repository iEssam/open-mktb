create or replace function public.rotate_account_identity(expected_identity text, identity_public text, recovery_public text,
  recovery_signature text, recovery_wrapped text, current_device uuid, device_signature text, device_wrapped text)
returns void language plpgsql security definer set search_path='' as $$
declare who uuid:=(select auth.uid()); current_key text;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  select identity_public_key into current_key from public.user_keys where user_id=who for update;
  if exists(select 1 from public.user_keys where user_id=who and directory is not null) then raise exception 'use authenticated directory transition'; end if;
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

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  inv public.invitations;
  is_super boolean := lower(new.email) = public.super_admin_email();
begin
  select * into inv from public.invitations
   where email = lower(new.email) and kind = 'invite' and status = 'pending'
   order by created_at desc limit 1;

  insert into public.profiles (id, email, full_name, is_admin, is_super_admin)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data ->> 'full_name', ''), is_super or coalesce(inv.grant_admin, false), is_super);

  if inv.id is not null then
    insert into public.project_members (project_id, user_id, role)
    select (x ->> 'projectId')::uuid, new.id, coalesce(x ->> 'role', 'developer')
      from jsonb_array_elements(inv.projects) x
      where exists (select 1 from public.projects p where p.id = (x ->> 'projectId')::uuid and p.security_manifest is null)
    on conflict do nothing;
  end if;
  return new;
end $function$;


