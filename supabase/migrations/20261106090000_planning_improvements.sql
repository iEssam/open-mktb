
alter table public.sprints add column if not exists name text check (name is null or length(name) <= 4096);

CREATE OR REPLACE FUNCTION public.enforce_envelopes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    when 'sprints' then array['closed','goal','name'] else array[]::text[] end;
  foreach col in array fields loop
    val:=n->col;
    if tg_op='UPDATE' and val is not distinct from o->col then continue; end if;
    if col in ('jira','closed','reply','name') and (val is null or val='null'::jsonb) then continue; end if;
    if col='mrs' and val='[]'::jsonb then continue; end if;
    if pending then raise exception 'project key rotation required'; end if;
    if jsonb_typeof(val)<>'string' or not private.valid_envelope(n->>col,epoch) then
      raise exception 'encrypted content must use the current project key';
    end if;
  end loop;
  if tg_table_name='activity' then
    if jsonb_typeof(new.meta)<>'object' or exists(select 1 from jsonb_object_keys(new.meta) k
      where k not in ('status','toId','points','sprintNumber','iid','job','env','auto','key','reply','trigger','source')) then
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
end $function$;

CREATE OR REPLACE FUNCTION private.require_content_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid; managed boolean; fields text[]; col text; val jsonb; n jsonb:=to_jsonb(new); o jsonb:='{}'; envelope text;
begin
  if tg_op='UPDATE' then o:=to_jsonb(old); end if;
  if tg_table_name in ('tasks','sprints') then pid:=new.project_id; else select project_id into pid from public.tasks where id=new.task_id; end if;
  select encrypted and security_manifest is not null into managed from public.projects where id=pid;
  if not coalesce(managed,false) then return new; end if;
  fields:=case tg_table_name when 'tasks' then array['title','description','mrs','jira'] when 'subtasks' then array['title']
    when 'task_links' then array['label','url'] when 'comments' then array['body'] when 'nudges' then array['message','reply']
    when 'sprints' then array['closed','goal','name'] else array[]::text[] end;
  foreach col in array fields loop
    val:=n->col;
    if tg_op='UPDATE' and val is not distinct from o->col then continue; end if;
    -- A sprint without a custom name stores null; there is nothing to authenticate.
    if col='name' and (val is null or val='null'::jsonb) then continue; end if;
    envelope:=n->>col;
    if coalesce(envelope,'') !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or split_part(envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated content revision required'; end if;
  end loop;
  if tg_table_name='activity' and n->'meta' ? 'reply' then
    envelope:=n->'meta'->>'reply';
    if coalesce(envelope,'') !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or split_part(envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated reply revision required'; end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.poker_command(operation_id uuid, task_id uuid, action text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who uuid:=(select auth.uid()); t public.tasks; s public.poker_sessions; receipt private.poker_receipts;
  request jsonb:=jsonb_build_object('taskId',task_id,'action',action,'payload',payload);
  members uuid[]; chosen integer; delta integer;
begin
  if operation_id is null or not private.is_active_member() then raise exception 'active account required' using errcode='42501'; end if;
  perform 1 from public.profiles where id=who for update;
  select * into t from public.tasks where id=poker_command.task_id for update;
  if not found or not private.is_project_member(t.project_id) then raise exception 'task unavailable' using errcode='42501'; end if;
  select * into receipt from private.poker_receipts where actor=who and poker_receipts.operation_id=poker_command.operation_id;
  if found then
    if receipt.request is distinct from request then raise exception 'operation id reused'; end if;
    return public.poker_snapshot(receipt.session_id);
  end if;
  if exists(select 1 from public.projects where id=t.project_id and status='buried') or
     exists(select 1 from public.sprints where id=t.sprint_id and status='done') then raise exception 'task is read only'; end if;
  if action='open' then
    select * into s from public.poker_sessions where poker_sessions.task_id=t.id and status in ('voting','revealed') for update;
    if not found then
      -- Only developers estimate. Supervisors watch and run the session (can_control), but never vote.
      select coalesce(array_agg(m.user_id order by m.user_id),'{}') into members from public.project_members m
        join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=t.project_id and m.role='developer';
      insert into public.poker_sessions(task_id,project_id,created_by,participant_ids) values(t.id,t.project_id,who,members) returning * into s;
    end if;
  else
    select * into s from public.poker_sessions where id=(payload->>'sessionId')::uuid and poker_sessions.task_id=t.id for update;
    if not found or s.status not in ('voting','revealed') or (payload->>'round')::integer is distinct from s.round then
      raise sqlstate 'PT409' using message='session changed';
    end if;
    if action='vote' then
      chosen:=(payload->>'points')::integer;
      -- participant_ids holds developers only, so a supervisor's vote is refused here.
      if s.status<>'voting' or not (who=any(s.participant_ids)) or chosen is null or chosen not in (1,2,3,5,8,13) then raise exception 'invalid vote'; end if;
      insert into private.poker_votes(session_id,round,user_id,points) values(s.id,s.round,who,chosen)
        on conflict(session_id,round,user_id) do update set points=excluded.points;
    else
      if s.created_by<>who and not private.can_manage_project(s.project_id) then raise exception 'host or supervisor required' using errcode='42501'; end if;
      if (payload->>'revision')::integer is distinct from s.revision then raise sqlstate 'PT409' using message='session changed'; end if;
      if action='reveal' then
        if s.status<>'voting' then raise exception 'already revealed'; end if;
        if not coalesce((payload->>'allowEarly')::boolean,false) and exists(
          select 1 from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded
          where m.project_id=s.project_id and m.user_id=any(s.participant_ids) and not exists(
            select 1 from private.poker_votes v where v.session_id=s.id and v.round=s.round and v.user_id=m.user_id)) then
          raise exception 'confirm early reveal';
        end if;
        s.status:='revealed';
      elsif action='restart' then
        s.status:='voting';s.round:=s.round+1;
        -- A new round re-reads who may vote: developers as they are now.
        select coalesce(array_agg(m.user_id order by m.user_id),'{}') into s.participant_ids from public.project_members m
          join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=s.project_id and m.role='developer';
      elsif action='cancel' then s.status:='cancelled';
      elsif action='approve' then
        chosen:=(payload->>'points')::integer;
        if s.status<>'revealed' or chosen is null or chosen not in (1,2,3,5,8,13) then raise exception 'reveal before approval'; end if;
        if (payload->>'taskRevision')::integer is distinct from t.revision then raise sqlstate 'PT409' using message='task changed'; end if;
        delta:=chosen-coalesce(t.points,0);
        -- Points are public metadata. Preserve ciphertext bytes and their authenticated field revisions.
        -- The codec explicitly permits a field revision below the enclosing row revision.
        update public.tasks set points=chosen,revision=revision+1 where id=t.id;
        if delta<>0 then
          update public.sprints set scope_changes=coalesce(scope_changes,'[]')||jsonb_build_array(jsonb_build_object('at',now(),'taskId',t.id,'delta',delta)),revision=revision+1
            where id=t.sprint_id and status='active';
          insert into public.activity(task_id,actor_id,kind,meta) values(t.id,who,'points',jsonb_build_object('points',chosen));
        end if;
        s.status:='closed';
      else raise exception 'invalid poker action'; end if;
    end if;
    update public.poker_sessions set status=s.status,round=s.round,participant_ids=s.participant_ids,revision=revision+1,updated_at=now() where id=s.id;
  end if;
  insert into private.poker_receipts(actor,operation_id,request,session_id) values(who,operation_id,request,s.id);
  return public.poker_snapshot(s.id);
end $function$;
revoke all on function public.poker_command(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.poker_command(uuid,uuid,text,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION private.refresh_poker_membership()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid := coalesce(new.project_id,old.project_id);
begin
  -- Leaving the project, or no longer being a developer, removes this round's vote.
  if tg_op='DELETE' or (tg_op='UPDATE' and old.role='developer' and new.role<>'developer') then
    delete from private.poker_votes v using public.poker_sessions s where v.session_id=s.id and s.project_id=pid
      and s.status in ('voting','revealed') and v.round=s.round and v.user_id=old.user_id;
  end if;
  update public.poker_sessions s set participant_ids=coalesce((select array_agg(m.user_id order by m.user_id)
    from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=pid and m.role='developer'),'{}'),
    revision=revision+1,updated_at=now() where s.project_id=pid and s.status in ('voting','revealed');
  return null;
end $function$;
revoke all on function private.refresh_poker_membership() from public,anon,authenticated;

delete from private.poker_votes v using public.poker_sessions s, public.project_members m
  where v.session_id=s.id and s.status in ('voting','revealed') and v.round=s.round
    and m.project_id=s.project_id and m.user_id=v.user_id and m.role<>'developer';
update public.poker_sessions s set participant_ids=coalesce((select array_agg(m.user_id order by m.user_id)
    from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded
    where m.project_id=s.project_id and m.role='developer'),'{}'),
  revision=revision+1, updated_at=now()
  where s.status in ('voting','revealed');
