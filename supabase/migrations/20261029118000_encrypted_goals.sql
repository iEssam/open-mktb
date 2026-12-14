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
    when 'sprints' then array['closed','goal'] else array[]::text[] end;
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

create or replace function private.require_content_revision() returns trigger language plpgsql security definer set search_path='' as $$
declare pid uuid; managed boolean; fields text[]; col text; val jsonb; n jsonb:=to_jsonb(new); o jsonb:='{}'; envelope text;
begin
  if tg_op='UPDATE' then o:=to_jsonb(old); end if;
  if tg_table_name in ('tasks','sprints') then pid:=new.project_id; else select project_id into pid from public.tasks where id=new.task_id; end if;
  select encrypted and security_manifest is not null into managed from public.projects where id=pid;
  if not coalesce(managed,false) then return new; end if;
  fields:=case tg_table_name when 'tasks' then array['title','description','mrs','jira'] when 'subtasks' then array['title']
    when 'task_links' then array['label','url'] when 'comments' then array['body'] when 'nudges' then array['message','reply']
    when 'sprints' then array['closed','goal'] else array[]::text[] end;
  foreach col in array fields loop
    val:=n->col;
    if tg_op='UPDATE' and val is not distinct from o->col then continue; end if;
    envelope:=n->>col;
    if coalesce(envelope,'') !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or split_part(envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated content revision required'; end if;
  end loop;
  if tg_table_name='activity' and n->'meta' ? 'reply' then
    envelope:=n->'meta'->>'reply';
    if coalesce(envelope,'') !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or split_part(envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated reply revision required'; end if;
  end if;
  return new;
end $$;

create function private.require_goal_envelope() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not (new.encrypted and new.security_manifest is not null) then return new; end if;
  if tg_op='UPDATE' and new.goal is not distinct from old.goal then return new; end if;
  if tg_op='INSERT' and new.goal='' then return new; end if;
  if new.goal !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or not private.valid_envelope(new.goal,new.key_version)
    or split_part(new.goal,'.',3)::bigint<>new.revision then
    raise exception 'encrypted project: goal must be encrypted with the current project key';
  end if;
  return new;
end $$;
revoke all on function private.require_goal_envelope() from public,anon,authenticated;
create trigger security_goal_envelope before insert or update on public.projects for each row execute function private.require_goal_envelope();
