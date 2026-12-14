create function private.check_task_sprint_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare target_status text; closed_snapshot jsonb;
begin
  if new.sprint_id is null then return new; end if;
  if tg_op='UPDATE' and new.sprint_id is not distinct from old.sprint_id then return new; end if;

  select s.status, s.closed into target_status, closed_snapshot from public.sprints s
    where s.id=new.sprint_id and s.project_id=new.project_id for share;
  -- A legacy import may restore a task that is already part of the frozen history.
  if target_status='done' and not coalesce(
    closed_snapshot @> jsonb_build_object('tasks',jsonb_build_array(jsonb_build_object('id',new.id))), false
  ) then
    raise sqlstate '23514' using message='That sprint is closed.';
  end if;
  return new;
end $$;

revoke all on function private.check_task_sprint_assignment() from public,anon,authenticated;
create trigger check_task_sprint_assignment before insert or update of sprint_id on public.tasks
  for each row execute function private.check_task_sprint_assignment();

create function private.record_task_reestimate() returns trigger
language plpgsql security definer set search_path='' as $$
declare delta integer:=coalesce(new.points,0)-coalesce(old.points,0);
begin
  if delta<>0 and new.sprint_id is not null and new.sprint_id=old.sprint_id then
    update public.sprints
       set scope_changes=scope_changes||jsonb_build_array(jsonb_build_object('at',now(),'taskId',new.id,'delta',delta)),
           revision=revision+1
     where id=new.sprint_id and project_id=new.project_id and status='active';
  end if;
  return new;
end $$;

revoke all on function private.record_task_reestimate() from public,anon,authenticated;
create trigger record_task_reestimate after update of points on public.tasks
  for each row when (old.points is distinct from new.points) execute function private.record_task_reestimate();

CREATE OR REPLACE FUNCTION public.poker_command(operation_id uuid, task_id uuid, action text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who uuid:=(select auth.uid()); t public.tasks; s public.poker_sessions; receipt private.poker_receipts;
  request jsonb:=jsonb_build_object('taskId',task_id,'action',action,'payload',payload);
  members uuid[]; chosen integer;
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
        -- Points are public metadata. Preserve ciphertext bytes and their authenticated field revisions.
        -- The codec explicitly permits a field revision below the enclosing row revision.
        update public.tasks set points=chosen,revision=revision+1 where id=t.id;
        if chosen is distinct from t.points then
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
