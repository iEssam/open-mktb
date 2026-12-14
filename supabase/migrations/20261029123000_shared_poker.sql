create table public.poker_sessions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  status text not null default 'voting' check(status in ('voting','revealed','closed','cancelled')),
  round integer not null default 1 check(round>0),
  revision integer not null default 1 check(revision>0),
  participant_ids uuid[] not null,
  updated_at timestamptz not null default now()
);
create unique index poker_one_active_task on public.poker_sessions(task_id) where status in ('voting','revealed');
alter table public.poker_sessions enable row level security;
create policy "poker: members read" on public.poker_sessions for select to authenticated using(private.is_project_member(project_id));
revoke all on public.poker_sessions from anon,authenticated;
grant select on public.poker_sessions to authenticated;
alter publication supabase_realtime add table public.poker_sessions;

create table private.poker_votes (
  session_id uuid not null references public.poker_sessions(id) on delete cascade,
  round integer not null,
  user_id uuid not null references public.profiles(id),
  points integer not null check(points in (1,2,3,5,8,13)),
  primary key(session_id,round,user_id)
);
create table private.poker_receipts (
  actor uuid not null, operation_id uuid not null, request jsonb not null, session_id uuid not null,
  primary key(actor,operation_id)
);
revoke all on private.poker_votes,private.poker_receipts from public,anon,authenticated;

create function public.poker_snapshot(session_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.poker_sessions; who uuid:=(select auth.uid()); participants jsonb;
begin
  select * into s from public.poker_sessions where id=session_id;
  if not found or not private.is_project_member(s.project_id) then raise exception 'session unavailable' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('userId',m.user_id,'hasVoted',v.user_id is not null,
    'value',case when s.status in ('revealed','closed') or m.user_id=who then v.points else null end) order by m.user_id),'[]')
    into participants from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded
    left join private.poker_votes v on v.session_id=s.id and v.round=s.round and v.user_id=m.user_id
    where m.project_id=s.project_id and m.user_id=any(s.participant_ids);
  return to_jsonb(s) || jsonb_build_object('participants',participants,'can_control',s.created_by=who or private.can_manage_project(s.project_id));
end $$;
revoke all on function public.poker_snapshot(uuid) from public,anon;
grant execute on function public.poker_snapshot(uuid) to authenticated;

create function public.poker_command(operation_id uuid, task_id uuid, action text, payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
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
      select array_agg(m.user_id order by m.user_id) into members from public.project_members m
        join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=t.project_id;
      insert into public.poker_sessions(task_id,project_id,created_by,participant_ids) values(t.id,t.project_id,who,members) returning * into s;
    end if;
  else
    select * into s from public.poker_sessions where id=(payload->>'sessionId')::uuid and poker_sessions.task_id=t.id for update;
    if not found or s.status not in ('voting','revealed') or (payload->>'round')::integer is distinct from s.round then
      raise sqlstate 'PT409' using message='session changed';
    end if;
    if action='vote' then
      chosen:=(payload->>'points')::integer;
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
        select array_agg(m.user_id order by m.user_id) into s.participant_ids from public.project_members m
          join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=s.project_id;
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
end $$;
revoke all on function public.poker_command(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.poker_command(uuid,uuid,text,jsonb) to authenticated;

create function private.refresh_poker_membership() returns trigger language plpgsql security definer set search_path='' as $$
declare pid uuid := coalesce(new.project_id,old.project_id);
begin
  if tg_op='DELETE' then
    delete from private.poker_votes v using public.poker_sessions s where v.session_id=s.id and s.project_id=pid
      and s.status in ('voting','revealed') and v.round=s.round and v.user_id=old.user_id;
  end if;
  update public.poker_sessions s set participant_ids=coalesce((select array_agg(m.user_id order by m.user_id)
    from public.project_members m join public.profiles p on p.id=m.user_id and p.active and p.onboarded where m.project_id=pid),'{}'),
    revision=revision+1,updated_at=now() where s.project_id=pid and s.status in ('voting','revealed');
  return null;
end $$;
revoke all on function private.refresh_poker_membership() from public,anon,authenticated;
create trigger poker_membership_changed after insert or update or delete on public.project_members for each row execute function private.refresh_poker_membership();

create function private.refresh_poker_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.active is distinct from old.active or new.onboarded is distinct from old.onboarded then
    delete from private.poker_votes v using public.poker_sessions s where v.session_id=s.id and s.status in ('voting','revealed') and v.round=s.round and v.user_id=new.id;
    update public.poker_sessions s set revision=revision+1,updated_at=now() where status in ('voting','revealed') and new.id=any(s.participant_ids);
  end if;
  return null;
end $$;
revoke all on function private.refresh_poker_profile() from public,anon,authenticated;
create trigger poker_profile_changed after update of active,onboarded on public.profiles for each row execute function private.refresh_poker_profile();
