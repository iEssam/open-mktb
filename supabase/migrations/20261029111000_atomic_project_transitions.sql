alter table public.projects add column revision integer not null default 1 check(revision>0);

create function private.guard_atomic_project_write() returns trigger
language plpgsql set search_path='' as $$
declare pid uuid; managed boolean;
begin
  if current_user = (select pg_catalog.pg_get_userbyid(relowner) from pg_catalog.pg_class where oid='public.projects'::regclass) then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  if tg_table_name='projects' then
    if tg_op='INSERT' then managed:=new.security_manifest is not null;
    else managed:=old.security_manifest is not null; end if;
  else
    if tg_op='DELETE' then pid:=old.project_id; else pid:=new.project_id; end if;
    select security_manifest is not null into managed from public.projects where id=pid;
  end if;
  if managed then raise exception 'use atomic project transition'; end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger security_atomic_project before insert or update on public.projects for each row execute function private.guard_atomic_project_write();
create trigger security_atomic_members before insert or update or delete on public.project_members for each row execute function private.guard_atomic_project_write();
revoke all on function private.guard_atomic_project_write() from public,anon,authenticated;

create function public.commit_project_transition(operation_id uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid:=(select auth.uid()); pid uuid:=(payload->>'projectId')::uuid;
  prior public.projects; patched public.projects; receipt private.security_operations;
  m jsonb:=payload->'policy'; member_id uuid; g jsonb; directory jsonb;
  is_new boolean; removed boolean; required_epoch integer; result jsonb; device jsonb;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=commit_project_transition.operation_id;
  if found then
    if receipt.kind<>'project' or receipt.request is distinct from payload then raise exception 'operation id reused'; end if;
    return receipt.result;
  end if;
  select * into prior from public.projects where id=pid for update;
  is_new:=not found;
  if not is_new then
    if not private.can_manage_project(pid) or not coalesce(prior.security_manifest->'supervisors' ? who::text,false) then raise exception 'verified supervisor required'; end if;
    if prior.security_manifest->>'signature' is distinct from payload->>'expectedPolicy' or prior.revision is distinct from (payload->>'expectedRevision')::integer then raise sqlstate 'PT409' using message='project changed'; end if;
  elsif payload->>'expectedPolicy' is not null or (payload->>'expectedRevision')::integer is distinct from 0 then raise sqlstate 'PT409' using message='project missing'; end if;
  if m->>'projectId' is distinct from pid::text or ((is_new or m is distinct from prior.security_manifest) and m->>'signer' is distinct from who::text)
    or jsonb_typeof(m->'members') is distinct from 'array' or jsonb_typeof(m->'supervisors') is distinct from 'array'
    or jsonb_array_length(m->'members')=0 or jsonb_array_length(m->'supervisors')=0
    or exists(select 1 from jsonb_array_elements_text(m->'supervisors') s where not (m->'members' ? s))
    or exists(select 1 from jsonb_array_elements_text(m->'members') x group by x having count(*)>1)
    or (is_new and not (m->'supervisors' ? who::text)) then raise exception 'invalid project policy'; end if;
  if exists(select 1 from jsonb_object_keys(coalesce(payload->'patch','{}')) k where k not in ('name','goal','color','mark','status','status_at','buried_at','gitlab','jira')) then raise exception 'invalid project patch'; end if;
  required_epoch:=(m->>'keyVersion')::integer;
  if required_epoch<1 then raise exception 'invalid key version'; end if;
  removed:=not is_new and exists(select 1 from public.project_members where project_id=pid and not (m->'members' ? user_id::text));
  if not is_new and prior.encrypted and (removed or prior.rotation_required) and required_epoch<>prior.key_version+1 then raise exception 'revocation requires the next key epoch'; end if;
  if not is_new and required_epoch not in (prior.key_version,prior.key_version+1) then raise exception 'invalid key epoch transition'; end if;
  if jsonb_typeof(payload->'grants') is distinct from 'array' then raise exception 'grant list required'; end if;
  for member_id in select value::uuid from jsonb_array_elements_text(m->'members') order by value loop
    if not exists(select 1 from public.profiles where id=member_id and active and onboarded) then raise exception 'active project members required'; end if;
    if (m->>'encrypted')::boolean then
      select k.directory into directory from public.user_keys k where user_id=member_id for share;
      if directory is null or directory->>'signature' is distinct from payload->'directories'->>member_id::text then raise sqlstate 'PT409' using message='verify the latest member device directories'; end if;
      if m->'authorities'->member_id::text->>'rootKey' is distinct from directory->>'rootKey'
        or m->'authorities'->member_id::text->>'revocationEpoch' is distinct from directory->>'revocationEpoch'
        then raise exception 'project authority does not match device directory'; end if;
      if not is_new and prior.encrypted and prior.security_manifest->'members' ? member_id::text
        and prior.security_manifest->'authorities'->member_id::text is distinct from m->'authorities'->member_id::text
        and required_epoch<>prior.key_version+1 then raise exception 'authority change requires the next key epoch'; end if;
    end if;
  end loop;
  if is_new then
    if required_epoch<>1 then raise exception 'new project starts at epoch one'; end if;
    insert into public.projects(id,name,created_by,encrypted,key_version,security_manifest)
      values(pid,coalesce(payload->'patch'->>'name',''),who,(m->>'encrypted')::boolean,required_epoch,m) returning * into prior;
  end if;
  patched:=jsonb_populate_record(prior,coalesce(payload->'patch','{}'));
  delete from public.project_members where project_id=pid and not (m->'members' ? user_id::text);
  for member_id in select value::uuid from jsonb_array_elements_text(m->'members') loop
    insert into public.project_members(project_id,user_id,role) values(pid,member_id,case when m->'supervisors' ? member_id::text then 'supervisor' else 'developer' end)
      on conflict(project_id,user_id) do update set role=excluded.role;
  end loop;
  for g in select value from jsonb_array_elements(payload->'grants') loop
    if g->>'projectId' is distinct from pid::text or g->>'grantedBy' is distinct from who::text
      or not (m->'members' ? (g->>'recipientUserId')) or (g->>'version')::integer not between 1 and required_epoch
      or coalesce(g->>'signature','') not like 'd2.%' or coalesce(length(g->>'wrappedKey'),0)=0 then raise exception 'invalid grant'; end if;
    select k.directory into directory from public.user_keys k where user_id=(g->>'recipientUserId')::uuid;
    if g->>'recipientDeviceId'<>'recovery' and not exists(select 1 from jsonb_array_elements(directory->'devices') x where x->>'id'=g->>'recipientDeviceId' and x->>'revoked'='false') then raise exception 'grant recipient device is not active'; end if;
    insert into public.project_key_grants(project_id,key_version,recipient_user_id,recipient_device_id,wrapped_key,granted_by,signature)
      values(pid,(g->>'version')::integer,(g->>'recipientUserId')::uuid,g->>'recipientDeviceId',g->>'wrappedKey',who,g->>'signature')
      on conflict(project_id,key_version,recipient_user_id,recipient_device_id) do update set wrapped_key=excluded.wrapped_key,granted_by=excluded.granted_by,signature=excluded.signature;
  end loop;
  if (m->>'encrypted')::boolean then
    for member_id in select value::uuid from jsonb_array_elements_text(m->'members') loop
      if not exists(select 1 from public.project_key_grants where project_id=pid and key_version=required_epoch and recipient_user_id=member_id and recipient_device_id='recovery') then raise exception 'recipient recovery grant missing'; end if;
      select k.directory into directory from public.user_keys k where user_id=member_id;
      for device in select value from jsonb_array_elements(directory->'devices') where value->>'revoked'='false' loop
        if not exists(select 1 from public.project_key_grants where project_id=pid and key_version=required_epoch and recipient_user_id=member_id and recipient_device_id=device->>'id') then raise exception 'recipient device grant missing'; end if;
      end loop;
    end loop;
  end if;
  update public.projects set name=patched.name,goal=patched.goal,color=patched.color,mark=patched.mark,status=patched.status,status_at=patched.status_at,
    buried_at=patched.buried_at,gitlab=patched.gitlab,jira=patched.jira,key_version=required_epoch,security_manifest=m,revision=case when is_new then 1 else prior.revision+1 end
    where id=pid returning revision into required_epoch;
  result:=jsonb_build_object('projectId',pid,'revision',required_epoch,'policy',m);
  insert into private.security_operations(actor,operation_id,kind,request,result) values(who,operation_id,'project',payload,result);
  return result;
end $$;
revoke all on function public.commit_project_transition(uuid,jsonb) from public,anon;
grant execute on function public.commit_project_transition(uuid,jsonb) to authenticated;
