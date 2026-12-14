create table public.push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 endpoint text not null unique check(length(endpoint) <= 2048),
 p256dh text not null, auth text not null,
 created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
create policy "own push devices" on public.push_subscriptions to authenticated
 using (user_id=auth.uid() and private.is_active_account())
 with check (user_id=auth.uid() and private.is_active_account());
create index push_subscriptions_user on public.push_subscriptions(user_id);

create table public.push_outbox (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 task_id uuid not null references public.tasks(id) on delete cascade,
 kind text not null check(kind in ('assignment','nudge','reply','comment','deadline')),
 event_key text not null unique,
 attempts integer not null default 0,
 delivered_at timestamptz,
 available_at timestamptz not null default now(),
 created_at timestamptz not null default now()
);
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from public, anon, authenticated;
grant all on public.push_outbox to service_role;
create index push_outbox_pending on public.push_outbox(available_at) where attempts < 5;

create function private.enqueue_task_push(recipient uuid, task uuid, event_kind text, event_id text) returns void
language sql security definer set search_path='' as $$
 insert into public.push_outbox(user_id,task_id,kind,event_key)
 select recipient,task,event_kind,event_id
 where recipient is not null and recipient is distinct from auth.uid()
 and exists(select 1 from public.push_subscriptions where user_id=recipient)
 on conflict(event_key) do nothing
$$;
revoke all on function private.enqueue_task_push(uuid,uuid,text,text) from public,anon,authenticated;

create function private.queue_task_push() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
 if tg_table_name='tasks' then
  if tg_op='INSERT' or new.assignee_id is distinct from old.assignee_id then
   perform private.enqueue_task_push(new.assignee_id,new.id,'assignment','assignment:'||gen_random_uuid()::text);
  end if;
 elsif tg_table_name='nudges' then
  if tg_op='INSERT' then
   perform private.enqueue_task_push(new.to_id,new.task_id,'nudge','nudge:'||new.id::text);
  elsif new.reply is not null and old.reply is null then
   perform private.enqueue_task_push(new.from_id,new.task_id,'reply','reply:'||new.id::text);
  end if;
 elsif tg_table_name='comments' then
  select assignee_id into recipient from public.tasks where id=new.task_id;
  if recipient is distinct from new.author_id then
   perform private.enqueue_task_push(recipient,new.task_id,'comment','comment:'||new.id::text);
  end if;
 end if;
 return new;
end $$;
revoke all on function private.queue_task_push() from public,anon,authenticated;
create trigger push_task_assignment after insert or update of assignee_id on public.tasks for each row execute function private.queue_task_push();
create trigger push_nudge after insert or update of reply on public.nudges for each row execute function private.queue_task_push();
create trigger push_comment after insert on public.comments for each row execute function private.queue_task_push();

create function public.claim_task_push() returns setof public.push_outbox
language plpgsql security definer set search_path='' as $$
begin
 insert into public.push_outbox(user_id,task_id,kind,event_key)
 select t.assignee_id,t.id,'deadline','deadline:'||t.id::text||':'||t.due_date::text||':'||t.assignee_id::text
 from public.tasks t where t.status <> 'done' and t.due_date=(now() at time zone 'Asia/Riyadh')::date
 and exists(select 1 from public.push_subscriptions s where s.user_id=t.assignee_id)
 on conflict(event_key) do nothing;
 delete from public.push_outbox q where q.created_at < now()-interval '2 days'
 or (q.kind in ('assignment','deadline') and not exists (
  select 1 from public.tasks t where t.id=q.task_id and t.assignee_id=q.user_id
  and (q.kind<>'deadline' or (t.status<>'done' and t.due_date=(now() at time zone 'Asia/Riyadh')::date))
 ))
 or not exists (
  select 1 from public.tasks t join public.projects p on p.id=t.project_id
  join public.workspace_members w on w.workspace_id=p.workspace_id and w.user_id=q.user_id
  join public.profiles u on u.id=q.user_id
  where t.id=q.task_id and u.active and w.status='active'
  and not exists(select 1 from public.workspace_project_removals r where r.project_id=p.id and r.user_id=q.user_id)
  and (w.role in ('owner','admin') or exists(select 1 from public.project_members m where m.project_id=p.id and m.user_id=q.user_id))
 );
 return query update public.push_outbox q set attempts=q.attempts+1,available_at=now()+interval '5 minutes'
 where q.id in (select x.id from public.push_outbox x where x.delivered_at is null and x.attempts<5 and x.available_at<=now()
 order by x.available_at limit 40 for update skip locked) returning q.*;
end $$;
revoke all on function public.claim_task_push() from public,anon,authenticated;
grant execute on function public.claim_task_push() to service_role;
