alter table public.user_keys add column directory jsonb;
alter table public.user_keys add column operation_revision bigint not null default 0;
alter table public.user_devices add column signing_public_key text;
create table private.security_operations (
  actor uuid not null references public.profiles(id) on delete cascade,
  operation_id uuid not null,
  kind text not null,
  request jsonb not null,
  result jsonb not null,
  primary key(actor,operation_id)
);
revoke all on private.security_operations from public,anon,authenticated;

create function private.guard_device_directory_write() returns trigger
language plpgsql set search_path='' as $$
declare who uuid; managed boolean;
begin
  if current_user = (select pg_catalog.pg_get_userbyid(relowner) from pg_catalog.pg_class where oid='public.user_keys'::regclass) then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  if tg_table_name='user_keys' then
    if tg_op='INSERT' then managed:=new.directory is not null;
    else managed:=old.directory is not null or (tg_op='UPDATE' and new.directory is not null); end if;
    if managed then raise exception 'use atomic device directory transition'; end if;
  else
    if tg_op='DELETE' then who:=old.user_id; else who:=new.user_id; end if;
    select directory is not null into managed from public.user_keys where user_id=who;
    if managed and not (tg_op='INSERT' and new.status='pending' and new.signing_public_key is not null) then
      raise exception 'use atomic device directory transition';
    end if;
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger security_directory_key_write before insert or update or delete on public.user_keys for each row execute function private.guard_device_directory_write();
create trigger security_directory_device_write before insert or update or delete on public.user_devices for each row execute function private.guard_device_directory_write();
revoke all on function private.guard_device_directory_write() from public,anon,authenticated;

create function public.commit_device_directory(operation_id uuid, expected_root text, expected_directory text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=(select auth.uid()); prior public.user_keys; receipt private.security_operations;
  d jsonb:=payload->'directory'; entry jsonb; existing public.user_devices; result jsonb;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  -- The profile lock serializes first enrollment as well as subsequent operations.
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=commit_device_directory.operation_id;
  if found then
    if receipt.kind<>'directory' or receipt.request is distinct from jsonb_build_array(expected_root,expected_directory,payload) then raise exception 'operation id reused'; end if;
    return receipt.result;
  end if;
  select * into prior from public.user_keys where user_id=who for update;
  if prior.identity_public_key is distinct from expected_root or prior.directory->>'signature' is distinct from expected_directory then raise sqlstate 'PT409' using message='device directory changed'; end if;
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
revoke all on function public.commit_device_directory(uuid,text,text,jsonb) from public,anon;
grant execute on function public.commit_device_directory(uuid,text,text,jsonb) to authenticated;
