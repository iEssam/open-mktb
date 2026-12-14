create or replace function private.is_active_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id=(select auth.uid()) and active)
$$;
revoke all on function private.is_active_account() from public, anon;
grant execute on function private.is_active_account() to authenticated, service_role;

do $$ declare t text; begin
  foreach t in array array['profiles','invitations','projects','project_members','sprints','sprint_capacity',
    'tasks','subtasks','task_links','comments','activity','nudges','meetings','meeting_participants',
    'user_keys','user_recovery','user_devices','project_key_grants'] loop
    execute format('create policy "security: active account" on public.%I as restrictive for all to authenticated using (private.is_active_account()) with check (private.is_active_account())',t);
  end loop;
end $$;

create or replace function private.is_project_member(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_member() and (private.is_admin() or exists (
    select 1 from public.project_members where project_id=pid and user_id=(select auth.uid())))
$$;
create or replace function private.can_manage_project(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_member() and (private.is_admin() or exists (
    select 1 from public.project_members where project_id=pid and user_id=(select auth.uid()) and role='supervisor'))
$$;

create policy "security: nudge membership" on public.nudges as restrictive for all to authenticated
using (private.is_project_member(private.task_project(task_id)))
with check (private.is_project_member(private.task_project(task_id)));
revoke update on public.nudges from authenticated;
grant update(reply, read) on public.nudges to authenticated;

create policy "security: grant membership" on public.project_key_grants as restrictive for all to authenticated
using (private.is_project_member(project_id)) with check (private.is_project_member(project_id));
create policy "security: capacity membership" on public.sprint_capacity as restrictive for all to authenticated
using (private.is_project_member(private.sprint_project(sprint_id)))
with check (private.is_project_member(private.sprint_project(sprint_id)));

alter table public.projects add column rotation_required boolean not null default false;
create or replace function public.guard_project_encryption() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted is distinct from old.encrypted then raise exception 'project encryption is immutable'; end if;
  if new.key_version < old.key_version then raise exception 'key version cannot go back'; end if;
  if old.rotation_required and not new.rotation_required and new.key_version <= old.key_version then
    raise exception 'complete key rotation before enabling writes';
  end if;
  if new.key_version > old.key_version then new.rotation_required := false; end if;
  return new;
end $$;

create function private.remove_member_keys() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.project_key_grants where project_id=old.project_id and recipient_user_id=old.user_id;
  update public.projects set rotation_required=true where id=old.project_id and encrypted;
  return old;
end $$;
create trigger security_member_removed after delete on public.project_members
for each row execute function private.remove_member_keys();
create function private.guard_membership_identity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.project_id<>old.project_id or new.user_id<>old.user_id then raise exception 'membership identity is immutable'; end if;
  return new;
end $$;
create trigger security_membership_identity before update on public.project_members
for each row execute function private.guard_membership_identity();

create function private.device_tombstone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' then
    -- Cascaded account erasure is permitted; application users cannot resurrect IDs.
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
create trigger security_device_delete before delete on public.user_devices for each row execute function private.device_tombstone();
create trigger security_device_revoke after update on public.user_devices for each row execute function private.device_tombstone();

create function private.valid_envelope(value text, epoch integer) returns boolean
language sql immutable set search_path = '' as $$
 select coalesce(value ~ ('^e[12]\.' || epoch::text || '\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'),false)
$$;
create or replace function public.enforce_envelopes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pid uuid; enc boolean; epoch integer; pending boolean; col text; val jsonb;
  fields text[]; n jsonb:=to_jsonb(new); o jsonb:='{}'::jsonb;
begin
  if tg_op='UPDATE' then o:=to_jsonb(old); end if;
  if tg_table_name in ('tasks','sprints') then pid:=new.project_id;
  else select project_id into pid from public.tasks where id=new.task_id; end if;
  -- Serialize with rotation to prevent stale-version writes racing an epoch change.
  select encrypted,key_version,rotation_required into enc,epoch,pending from public.projects where id=pid for share;
  if not coalesce(enc,false) then return new; end if;
  fields:=case tg_table_name when 'tasks' then array['title','description','mrs','jira']
    when 'subtasks' then array['title'] when 'task_links' then array['label','url']
    when 'comments' then array['body'] when 'nudges' then array['message','reply']
    when 'sprints' then array['closed'] else array[]::text[] end;
  foreach col in array fields loop
    val:=n->col;
    if tg_op='UPDATE' and val is not distinct from o->col then continue; end if;
    if col in ('jira','closed','reply') and (val is null or val='null'::jsonb) then continue; end if;
    if col='mrs' and val='[]'::jsonb then continue; end if;
    if pending then raise exception 'project key rotation required'; end if;
    if jsonb_typeof(val)<>'string' or not private.valid_envelope(n->>col,epoch) then
      raise exception 'encrypted content must use the current project key';
    end if;
  end loop;
  if tg_table_name='activity' then
    if jsonb_typeof(new.meta)<>'object' or exists(select 1 from jsonb_object_keys(new.meta) k
      where k not in ('status','toId','points','sprintNumber','iid','job','env','auto','key','reply')) then
      raise exception 'unexpected activity metadata';
    end if;
    if new.meta ? 'reply' and (pending or not private.valid_envelope(new.meta->>'reply',epoch)) then
      raise exception 'activity reply must use the current project key';
    end if;
    for col,val in select key,value from jsonb_each(new.meta) loop
      if col in ('points','sprintNumber','iid') and val<>'null'::jsonb and jsonb_typeof(val)<>'number' then
        raise exception 'activity numeric metadata required';
      elsif col='toId' and val<>'null'::jsonb and (jsonb_typeof(val)<>'string' or val#>>'{}' !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') then
        raise exception 'activity recipient must be a UUID';
      elsif col in ('status','auto') and (jsonb_typeof(val)<>'string' or val#>>'{}' not in ('todo','doing','blocked','review','done')) then
        raise exception 'invalid activity status';
      elsif col='env' and (jsonb_typeof(val)<>'string' or val#>>'{}' not in ('staging','production')) then
        raise exception 'invalid deployment environment';
      elsif col in ('job','key') and (jsonb_typeof(val)<>'string' or length(val#>>'{}')>256) then
        raise exception 'invalid activity label';
      end if;
    end loop;
  end if;
  return new;
end $$;

revoke all on function private.remove_member_keys(),private.guard_membership_identity(),private.device_tombstone(),private.valid_envelope(text,integer) from public,anon,authenticated;
