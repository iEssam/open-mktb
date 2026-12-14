alter table public.subtasks
  add column in_review boolean not null default false,
  add constraint subtasks_review_is_open check (not (done and in_review));
alter table public.tasks add column subtask_sequence integer not null default 0 check (subtask_sequence >= 0);

create or replace function private.require_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.revision = old.revision + 1 then return new; end if;
  if tg_table_name = 'tasks' and new.revision = old.revision then
    if new.subtask_sequence > old.subtask_sequence
      and to_jsonb(new) - 'subtask_sequence' = to_jsonb(old) - 'subtask_sequence' then return new; end if;
  end if;
  raise exception 'stale or missing record revision' using errcode = 'PT409';
end $$;

with legacy as (
  select task_id from public.subtasks group by task_id
  having min(position) < 0 or count(*) <> count(distinct position)
), numbered as (
  select s.id, row_number() over (partition by s.task_id order by s.position, s.id) - 1 as position
  from public.subtasks s join legacy using (task_id)
)
update public.subtasks s set position = n.position, revision = s.revision + 1
from numbered n where s.id = n.id and s.position <> n.position;

update public.tasks t set subtask_sequence = positions.next_position
from (select task_id, max(position) + 1 as next_position from public.subtasks group by task_id) positions
where t.id = positions.task_id;

alter table public.subtasks
  add constraint subtasks_task_position_unique unique (task_id, position),
  add constraint subtasks_task_id_unique unique (task_id, id);

create function private.keep_subtask_sequence() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.subtask_sequence := greatest(old.subtask_sequence, new.subtask_sequence);
  return new;
end $$;

create trigger keep_subtask_sequence before update of subtask_sequence on public.tasks
for each row execute function private.keep_subtask_sequence();

create function private.normalize_subtask_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.tasks set subtask_sequence = greatest(subtask_sequence, new.position) + 1
    where id = new.task_id returning subtask_sequence - 1 into new.position;
  else
    if new.task_id is distinct from old.task_id then raise exception 'subtask parent is immutable'; end if;
    new.position := old.position;
  end if;
  if new.done then new.in_review := false; end if;
  return new;
end $$;

create trigger normalize_subtask_write before insert or update on public.subtasks
for each row execute function private.normalize_subtask_write();

alter table public.integration_task_links
  add column subtask_id uuid,
  add column last_subtask_status text check (last_subtask_status in ('open', 'review', 'done')),
  add constraint integration_link_subtask foreign key (task_id, subtask_id)
    references public.subtasks(task_id, id) on delete cascade;
create index integration_links_subtask on public.integration_task_links(subtask_id) where subtask_id is not null;

create function private.complete_task_from_subtasks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parent public.tasks; config jsonb;
begin
  select * into parent from public.tasks where id = new.task_id for no key update;
  if not found or parent.status = 'done' then return new; end if;
  if not exists(select 1 from public.subtasks where id = new.id and done)
    or exists(select 1 from public.sprints where id = parent.sprint_id and status = 'done')
    or exists(select 1 from public.subtasks where task_id = parent.id and not done)
    or not exists(select 1 from public.integration_connections where project_id = parent.project_id and enabled and configured)
    then return new; end if;
  config := private.git_automation_config(parent.project_id);
  if not (config->'events'->'merged'->>'enabled')::boolean or config->'events'->'merged'->>'status' <> 'done'
    then return new; end if;

  update public.tasks set status = 'done', done_at = now(), revision = revision + 1 where id = parent.id;
  insert into public.activity(task_id, actor_id, kind, meta, workspace_id)
  values(parent.id, null, 'status', '{"status":"done","auto":"done","trigger":"subtasks_done"}', parent.workspace_id);
  return new;
end $$;

create constraint trigger complete_task_from_subtasks after update on public.subtasks
deferrable initially deferred for each row when (not old.done and new.done)
execute function private.complete_task_from_subtasks();

create or replace function private.git_completion_tasks(p_policy text, p_multiple text, p_item uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(l.task_id), '{}'::uuid[]) from public.integration_task_links l
  where l.item_id = p_item and l.subtask_id is null and private.git_qualifies(p_policy, l.closing, l.in_title)
    and exists(select 1 from public.integration_items i where i.id = p_item and i.kind = 'merge_request' and i.state = 'merged')
    and (p_multiple = 'first' or not exists(
      select 1 from public.integration_task_links o join public.integration_items j on j.id = o.item_id
      where o.task_id = l.task_id and o.subtask_id is null and j.kind = 'merge_request'
        and j.state in ('open', 'draft') and private.git_qualifies(p_policy, o.closing, o.in_title)
    ))
$$;

create function private.apply_subtask_git_automation(
  p_item uuid, p_subtask uuid, p_event text, p_prev_state text, p_config jsonb
) returns void
language plpgsql set search_path = '' as $$
declare child public.subtasks; link public.integration_task_links; current_status text; target text;
begin
  select * into link from public.integration_task_links where item_id = p_item and subtask_id = p_subtask;
  if not found then return; end if;
  -- Lock in the same order as the web task bundle and serialize sibling completions across repositories.
  perform 1 from public.tasks t where t.id = link.task_id
    and not exists(select 1 from public.sprints where id = t.sprint_id and status = 'done') for no key update;
  if not found then return; end if;
  select * into child from public.subtasks where id = p_subtask for no key update;
  if not found or child.done then return; end if;
  current_status := case when child.in_review then 'review' else 'open' end;
  if p_config->>'manual' = 'respect' and link.last_subtask_status is not null
    and current_status <> link.last_subtask_status then return; end if;

  if p_event in ('opened', 'ready') and (p_config->'events'->p_event->>'enabled')::boolean then
    target := 'review';
  elsif p_event = 'merged' and (p_config->'events'->'merged'->>'enabled')::boolean
      and private.git_qualifies(p_config->>'completion', link.closing, link.in_title)
      and (p_config->>'multiple' = 'first' or not exists(
        select 1 from public.integration_task_links l join public.integration_items i on i.id = l.item_id
        where l.subtask_id = p_subtask and i.kind = 'merge_request' and i.state in ('open', 'draft')
          and private.git_qualifies(p_config->>'completion', l.closing, l.in_title)
      )) then
    target := 'done';
  elsif p_event in ('closed', 'converted_to_draft') and p_prev_state = 'open'
      and not exists(
        select 1 from public.integration_task_links l join public.integration_items i on i.id = l.item_id
        where l.subtask_id = p_subtask and i.kind = 'merge_request' and i.state = 'open'
      ) then
    target := 'open';
  end if;

  if target is null or current_status = target then return; end if;
  update public.subtasks set done = target = 'done', in_review = target = 'review', revision = revision + 1
  where id = p_subtask;
  update public.integration_task_links set last_subtask_status = target
  where item_id = p_item and task_id = link.task_id;
end $$;

revoke all on function private.keep_subtask_sequence(), private.normalize_subtask_write(),
  private.complete_task_from_subtasks(), private.apply_subtask_git_automation(uuid,uuid,text,text,jsonb)
from public, anon, authenticated;

create or replace function private.apply_git_automation(c public.integration_connections,cfg jsonb,p_trigger text,p_lifecycle text,p_tasks uuid[],p_ref text,p_url text) returns void
language plpgsql security definer set search_path='' as $$
declare target text; t public.tasks;
begin
 if not coalesce((cfg->'events'->p_trigger->>'enabled')::boolean,false) then return; end if;
 target:=cfg->'events'->p_trigger->>'status';
 for t in select x.* from public.tasks x where x.id=any(p_tasks) and x.project_id=c.project_id
  and not exists(select 1 from public.sprints s where s.id=x.sprint_id and s.status='done') order by x.id for update loop
  continue when t.status=target;
  continue when target='done' and exists(select 1 from public.subtasks where task_id=t.id and not done);
  -- Done work is not reopened, and blocked work is not pulled forward by lifecycle noise; a merge that completes a blocked task is allowed.
  continue when t.status='done' and coalesce((cfg->>'protectDone')::boolean,true);
  continue when t.status='blocked' and coalesce((cfg->>'protectBlocked')::boolean,true) and not (p_trigger='merged' and target='done');
  -- A status moved by a person since automation last wrote it is final for this request lifecycle.
  continue when cfg->>'manual'='respect' and exists(select 1 from public.integration_automation_marks m where m.task_id=t.id and m.lifecycle=p_lifecycle and m.status<>t.status);
  update public.tasks set status=target,revision=revision+1,
   done_at=case when target='done' then now() when t.status='done' then null else t.done_at end where id=t.id;
  insert into public.activity(task_id,actor_id,kind,meta,workspace_id)
  values(t.id,null,'status',jsonb_build_object('status',target,'auto',target,'trigger',p_trigger,'source',c.provider,
   'iid',case when p_ref ~ '^[0-9]{1,9}$' then to_jsonb(p_ref::integer) end),c.workspace_id);
  insert into public.integration_automation_marks(task_id,lifecycle,project_id,workspace_id,status) values(t.id,p_lifecycle,c.project_id,c.workspace_id,target)
  on conflict(task_id,lifecycle) do update set status=excluded.status;
 end loop;
end $$;

create or replace function public.receive_integration_event(p_id uuid,p_version integer,p_delivery text,p_digest text,p_event jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare c public.integration_connections; item public.integration_items; previous_digest text; outcome text:='ignored'; k text; eid text; occurred timestamptz;
 prev_state text; new_state text; trig text; cfg jsonb; ids uuid[];
  branch_subtask_key text; branch_parent_key text; branch_position bigint;
  branch_task uuid; branch_subtask uuid; had_subtask_link boolean;
begin
 select * into c from public.integration_connections where id=p_id and enabled and configured for update;
 if not found or c.credential_version is distinct from p_version then raise exception 'connection disabled or changed'; end if;
 if length(p_delivery)>200 or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid receipt'; end if;
 select digest into previous_digest from public.integration_deliveries where connection_id=p_id and delivery_id=p_delivery;
 if found then
  return case when previous_digest<>p_digest then 'conflict' else 'duplicate' end;
 end if;
 if p_event is not null then
  k:=p_event->>'kind';eid:=p_event->>'externalId';occurred:=(p_event->>'occurredAt')::timestamptz;
  if k not in ('merge_request','pipeline','deployment','branch') or (k<>'branch' and eid !~ '^[1-9][0-9]{0,15}$') or occurred>now()+interval '5 minutes'
   or left(p_event->>'url',length(c.base_url||'/'||c.repository_path||'/'))<>c.base_url||'/'||c.repository_path||'/' then raise exception 'invalid normalized event'; end if;
  branch_subtask_key := p_event->>'subtaskKey';
  if branch_subtask_key is not null then
    if k not in ('branch', 'merge_request') or branch_subtask_key !~ '^[A-Z][A-Z0-9]{0,19}-[1-9][0-9]{0,9}-[1-9][0-9]{0,9}$'
      then raise exception 'invalid normalized subtask key'; end if;
    branch_parent_key := regexp_replace(branch_subtask_key, '-[0-9]+$', '');
    branch_position := substring(branch_subtask_key from '[0-9]+$')::bigint - 1;
  end if;
  if k='branch' and branch_subtask_key is not null then
    if exists(select 1 from public.tasks t join public.subtasks s on s.task_id=t.id
      where t.project_id=c.project_id and upper(t.key)=branch_parent_key and s.position=branch_position)
      then outcome:='processed';
      else outcome:='unmatched';
    end if;
  elsif k='branch' then
   -- A new branch has no stored item; it only drives the branch-created rule for tasks named in the branch.
   select coalesce(array_agg(t.id),'{}'::uuid[]) into ids from public.tasks t where t.project_id=c.project_id
    and upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)));
   if cardinality(ids)=0 then outcome:='unmatched';
   else
    outcome:='processed';
    perform private.apply_git_automation(c,private.git_automation_config(c.project_id),'branch_created','branch',ids,null,p_event->>'url');
   end if;
  else
   select * into item from public.integration_items where connection_id=p_id and kind=k and external_id=eid for update;
   prev_state:=item.state;
   if found and (occurred<item.occurred_at or (item.state='merged' and k='merge_request' and p_event->>'state'<>'merged')
    or (k in ('pipeline','deployment') and occurred=item.occurred_at and item.state in ('passed','failed','canceled','skipped') and p_event->>'state' in ('running','pending','manual'))
    or (k in ('pipeline','deployment') and item.state='running' and p_event->>'state'='pending')) then outcome:='stale';
   else
    insert into public.integration_items(connection_id,project_id,workspace_id,kind,external_id,url,state,review,environment,sha,related_merge_request_id,occurred_at)
    values(c.id,c.project_id,c.workspace_id,k,eid,p_event->>'url',p_event->>'state',p_event->>'review',p_event->>'environment',p_event->>'sha',p_event->>'relatedMergeRequestId',occurred)
    on conflict(connection_id,kind,external_id) do update set state=excluded.state,review=coalesce(excluded.review,public.integration_items.review),environment=excluded.environment,sha=coalesce(excluded.sha,public.integration_items.sha),related_merge_request_id=coalesce(excluded.related_merge_request_id,public.integration_items.related_merge_request_id),occurred_at=excluded.occurred_at
    returning * into item;
    if branch_subtask_key is not null then
      select t.id into branch_task from public.tasks t
      where t.project_id=c.project_id and upper(t.key)=branch_parent_key for no key update;
      select s.id into branch_subtask from public.subtasks s
      where s.task_id=branch_task and s.position=branch_position;
      -- Reclassify links made before subtask routing was available, once a current event names the branch.
      delete from public.integration_task_links
      where item_id=item.id and (branch_subtask is null or task_id<>branch_task);
      if branch_subtask is not null then
        select exists(select 1 from public.integration_task_links where item_id=item.id and subtask_id=branch_subtask)
        into had_subtask_link;
        insert into public.integration_task_links(item_id,task_id,project_id,workspace_id,subtask_id,closing,in_title)
        values(item.id,branch_task,c.project_id,c.workspace_id,branch_subtask,
          coalesce(p_event->'closingKeys','[]'::jsonb) ?| array[branch_subtask_key,branch_parent_key],true)
        on conflict(item_id,task_id) do update set subtask_id=excluded.subtask_id,closing=excluded.closing,in_title=true,
          last_subtask_status=case when public.integration_task_links.subtask_id=excluded.subtask_id
            then public.integration_task_links.last_subtask_status end;
        if not had_subtask_link and prev_state='open' and item.state='open' then prev_state:=null; end if;
      end if;
    else
      insert into public.integration_task_links(item_id,task_id,project_id,workspace_id,closing,in_title)
      select item.id,t.id,c.project_id,c.workspace_id,
       upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'closingKeys','[]'::jsonb))),
       upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'titleKeys','[]'::jsonb)))
      from public.tasks t where t.project_id=c.project_id and (
       upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)))
       or exists(select 1 from public.integration_task_links l join public.integration_items i on i.id=l.item_id
         where l.task_id=t.id and i.connection_id=c.id and (k<>'merge_request' or l.subtask_id is null)
          and ((item.sha is not null and i.sha=item.sha)
          or (i.kind='merge_request' and i.external_id=p_event->>'relatedMergeRequestId')))
      ) on conflict(item_id,task_id) do update set closing=excluded.closing,in_title=excluded.in_title
        where k='merge_request' and public.integration_task_links.subtask_id is null;
    end if;
    -- Backfill related events that arrived before the merge request or its task link.
    insert into public.integration_task_links(item_id,task_id,project_id,workspace_id)
    select other.id,l.task_id,c.project_id,c.workspace_id from public.integration_items other
    join public.integration_task_links l on l.item_id=item.id
    where other.connection_id=c.id and ((item.sha is not null and other.sha=item.sha)
     or (item.kind='merge_request' and other.related_merge_request_id=item.external_id)) on conflict do nothing;
    outcome:=case when exists(select 1 from public.integration_task_links where item_id=item.id) then 'processed' else 'unmatched' end;
    if k='merge_request' then
     -- Only a real lifecycle transition drives status; repeated webhooks for the same state change nothing.
     new_state:=p_event->>'state';
     trig:=case
      when new_state='merged' and prev_state is distinct from 'merged' then 'merged'
      when new_state='closed' and prev_state is distinct from 'closed' then 'closed'
      when new_state='draft' and (prev_state is null or prev_state='closed') then 'draft_opened'
      when new_state='open' and prev_state='draft' then 'ready'
      when new_state='draft' and prev_state='open' then 'converted_to_draft'
      when new_state='open' and (prev_state is null or prev_state='closed') then 'opened'
      when new_state='open' and prev_state='open' and coalesce((p_event->>'pushed')::boolean,false) then 'pushed'
      else null end;
     if trig is not null then
      cfg:=private.git_automation_config(c.project_id);
      if branch_subtask is not null then
        perform private.apply_subtask_git_automation(item.id,branch_subtask,trig,prev_state,cfg);
      elsif branch_subtask_key is null and trig<>'converted_to_draft' then
        if trig='merged' then ids:=private.git_completion_tasks(cfg->>'completion',cfg->>'multiple',item.id);
        else
          select coalesce(array_agg(l.task_id),'{}'::uuid[]) into ids from public.integration_task_links l
          where l.item_id=item.id and l.subtask_id is null;
        end if;
        perform private.apply_git_automation(c,cfg,trig,item.id::text,ids,item.external_id,item.url);
      end if;
     end if;
    end if;
   end if;
  end if;
 end if;
 insert into public.integration_deliveries(connection_id,delivery_id,digest,project_id,workspace_id,outcome) values(c.id,p_delivery,p_digest,c.project_id,c.workspace_id,outcome);
 update public.integration_connections set last_received_at=now(),last_outcome=outcome where id=c.id;
 return outcome;
end $$;
