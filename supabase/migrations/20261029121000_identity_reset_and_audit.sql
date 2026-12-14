create table private.admin_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  target uuid
);
revoke all on private.admin_audit_log from public,anon,authenticated;

create function public.log_admin_action(p_actor uuid, p_action text, p_target uuid default null) returns void
language sql security definer set search_path='' as $$
  insert into private.admin_audit_log(actor,action,target) values(p_actor,p_action,p_target)
$$;
create function public.read_admin_audit(p_limit integer default 100) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id desc),'[]'::jsonb)
  from (select id,at,actor,action,target from private.admin_audit_log order by id desc limit least(greatest(p_limit,1),500)) t
$$;

create table private.identity_reset_approvals (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
revoke all on private.identity_reset_approvals from public,anon,authenticated;

create function public.approve_identity_reset(p_approver uuid, p_target uuid) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare expiry timestamptz:=now()+interval '24 hours';
begin
  if not exists(select 1 from public.profiles where id=p_approver and active and is_super_admin) then raise exception 'super administrator required'; end if;
  if not exists(select 1 from public.user_keys k join public.profiles p on p.id=k.user_id where k.user_id=p_target and k.directory is not null and p.active) then
    raise exception 'target has no device-authority account'; end if;
  insert into private.identity_reset_approvals(user_id,approved_by,expires_at) values(p_target,p_approver,expiry)
    on conflict(user_id) do update set approved_by=excluded.approved_by,approved_at=now(),expires_at=excluded.expires_at,used_at=null;
  insert into private.admin_audit_log(actor,action,target) values(p_approver,'identity-reset-approved',p_target);
  return expiry;
end $$;

revoke all on function public.log_admin_action(uuid,text,uuid),public.read_admin_audit(integer),public.approve_identity_reset(uuid,uuid) from public,anon,authenticated;
grant execute on function public.log_admin_action(uuid,text,uuid),public.read_admin_audit(integer),public.approve_identity_reset(uuid,uuid) to service_role;

create or replace function public.commit_device_directory_verified(acting_user uuid, operation_id uuid, expected_root text, expected_directory text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=acting_user; prior public.user_keys; receipt private.security_operations; appr private.identity_reset_approvals;
  d jsonb:=payload->'directory'; entry jsonb; existing public.user_devices; result jsonb;
begin
  if who is null or not exists(select 1 from public.profiles p where p.id=who and p.active and p.onboarded) then raise exception 'active account required'; end if;
  -- The profile lock serializes first enrollment as well as subsequent operations.
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=commit_device_directory_verified.operation_id;
  if found then
    if receipt.kind<>'directory' or receipt.request is distinct from jsonb_build_array(expected_root,expected_directory,payload) then raise exception 'operation id reused'; end if;
    return receipt.result;
  end if;
  select * into prior from public.user_keys where user_id=who for update;
  if prior.identity_public_key is distinct from expected_root or prior.directory->>'signature' is distinct from expected_directory then raise sqlstate 'PT409' using message='device directory changed'; end if;
  -- Replacing the root key of an account that already has a device directory is an identity reset:
  -- a stolen login must not be able to do it alone, so it needs a one-time super-administrator approval.
  if prior.directory is not null and prior.identity_public_key is distinct from payload->>'root' then
    select * into appr from private.identity_reset_approvals where user_id=who for update;
    if not found or appr.used_at is not null or appr.expires_at<=now() then raise exception 'identity reset requires administrator approval'; end if;
    update private.identity_reset_approvals set used_at=now() where user_id=who;
    insert into private.admin_audit_log(actor,action,target) values(who,'identity-reset-used',who);
  end if;
  if d->>'userId' is distinct from who::text or d->>'rootKey' is distinct from payload->>'root'
    or d->>'schema' is distinct from '1' or jsonb_typeof(d->'devices') is distinct from 'array'
    or coalesce(length(d->>'signature'),0)=0 or jsonb_array_length(d->'devices')>256 then raise exception 'invalid directory'; end if;
  if prior.directory is not null and prior.identity_public_key=payload->>'root' then
    if (d->>'revision')::bigint <> (prior.directory->>'revision')::bigint+1 or d->>'previous' is distinct from prior.directory->>'signature' then raise sqlstate 'PT409' using message='directory revision mismatch'; end if;
    if (d->>'revocationEpoch')::bigint is distinct from
      ((prior.directory->>'revocationEpoch')::bigint + case when exists(
        select 1 from jsonb_array_elements(d->'devices') n
        where n->>'revoked'='true' and not exists(
          select 1 from jsonb_array_elements(prior.directory->'devices') o
          where o->>'id'=n->>'id' and o->>'revoked'='true')) then 1 else 0 end)
      then raise exception 'invalid revocation epoch'; end if;
  elsif (d->>'revision')::bigint is distinct from 1 then raise exception 'new root starts at revision one'; end if;
  if (prior.directory is null or prior.identity_public_key is distinct from payload->>'root')
    and (d->>'revocationEpoch')::bigint is distinct from 0 then raise exception 'new root starts at revocation epoch zero'; end if;
  if prior.identity_public_key is not null and
    (prior.identity_public_key is distinct from payload->>'root' or (d->>'revocationEpoch')::bigint>coalesce((prior.directory->>'revocationEpoch')::bigint,0))
    and prior.operation_revision is distinct from (payload->>'expectedHistoryRevision')::bigint
    then raise sqlstate 'PT409' using message='signed history changed; collect and authorize revocation again'; end if;
  if exists(select 1 from jsonb_array_elements(d->'devices') x group by x->>'id' having count(*)>1) then raise exception 'duplicate device'; end if;
  if payload->'device' is not null and payload->'device'<>'null'::jsonb then
    insert into public.user_devices(device_id,user_id,public_key,signing_public_key,label,status)
      values((payload->'device'->>'id')::uuid,who,payload->'device'->>'publicKey',payload->'device'->>'signingPublicKey',coalesce(payload->'device'->>'label',''),'pending')
      on conflict(device_id) do nothing;
  end if;
  for existing in select * from public.user_devices where user_id=who for update loop
    select x into entry from jsonb_array_elements(d->'devices') x where x->>'id'=existing.device_id::text;
    if entry is null then
      if existing.status='active' or existing.status='revoked' then raise exception 'directory must retain device tombstones'; end if;
      continue;
    end if;
    if entry->>'encryptionKey' is distinct from existing.public_key
      or (existing.signing_public_key is not null and entry->>'signingKey' is distinct from existing.signing_public_key)
      or jsonb_typeof(entry->'revoked') is distinct from 'boolean' then raise exception 'device identity mismatch'; end if;
    if existing.status='revoked' and not (entry->>'revoked')::boolean then raise exception 'revoked device cannot return'; end if;
    if existing.status<>'revoked' then
      update public.user_devices set status=case when (entry->>'revoked')::boolean then 'revoked' else 'active' end,
        signing_public_key=entry->>'signingKey',wrapped_identity=null,signature=null where device_id=existing.device_id;
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(d->'devices') x where not exists(select 1 from public.user_devices u where u.device_id=(x->>'id')::uuid and u.user_id=who)) then raise exception 'unknown directory device'; end if;
  insert into public.user_keys(user_id,identity_public_key,recovery_public_key,recovery_signature,directory)
    values(who,payload->>'root',payload->>'recoveryPublic',payload->>'recoverySignature',d)
    on conflict(user_id) do update set identity_public_key=excluded.identity_public_key,recovery_public_key=excluded.recovery_public_key,recovery_signature=excluded.recovery_signature,directory=excluded.directory;
  insert into public.user_recovery(user_id,wrapped_identity) values(who,payload->>'wrappedRecovery')
    on conflict(user_id) do update set wrapped_identity=excluded.wrapped_identity;
  if prior.identity_public_key is distinct from payload->>'root' and prior.identity_public_key is not null then
    -- Keep recovery envelopes and retained historical signatures. Recovery authority
    -- certifies their exact digests; deleting them here would make crashes lose keys.
    delete from public.project_key_grants where recipient_user_id=who and recipient_device_id<>'recovery';
    update public.projects set rotation_required=true where encrypted and id in(select project_id from public.project_members where user_id=who);
  end if;
  result:=jsonb_build_object('directory',d);
  insert into private.security_operations(actor,operation_id,kind,request,result) values(who,operation_id,'directory',jsonb_build_array(expected_root,expected_directory,payload),result);
  return result;
end $$;
