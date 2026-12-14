alter table public.integration_task_links add column closing boolean not null default false, add column in_title boolean not null default false;

create table public.project_git_automation (
 project_id uuid primary key references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 config jsonb not null, updated_at timestamptz not null default now(),
 legacy boolean not null default false
);
create table public.integration_automation_marks (
 task_id uuid not null references public.tasks(id) on delete cascade,
 lifecycle text not null,
 project_id uuid not null references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 status text not null, primary key(task_id,lifecycle)
);
do $$ declare tab text; begin
 foreach tab in array array['project_git_automation','integration_automation_marks'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated',tab);
  execute format('grant all on public.%I to service_role',tab);
  execute format('create trigger a_tenant before insert or update on public.%I for each row execute function private.tenant_row()',tab);
  execute format('create policy tenant_boundary on public.%I as restrictive for all to authenticated using (private.workspace_member(workspace_id)) with check(private.workspace_member(workspace_id))',tab);
 end loop;
end $$;

do $$ declare src text; begin
 select prosrc into src from pg_proc where oid='public.enforce_envelopes()'::regprocedure;
 src:=replace(src,'''auto'',''key'',''reply'')','''auto'',''key'',''reply'',''trigger'',''source'')');
 if src not like '%''trigger'',''source''%' then raise exception 'activity metadata whitelist not found'; end if;
 execute 'create or replace function public.enforce_envelopes() returns trigger language plpgsql security definer set search_path = '''' as $body$' || src || '$body$';
end $$;

create function private.git_automation_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"events":{
  "branch_created":{"enabled":true,"status":"doing"},
  "draft_opened":{"enabled":false,"status":"doing"},
  "opened":{"enabled":true,"status":"review"},
  "ready":{"enabled":true,"status":"review"},
  "pushed":{"enabled":false,"status":"review"},
  "merged":{"enabled":true,"status":"done"},
  "closed":{"enabled":false,"status":"todo"}},
  "completion":"closing_keywords","manual":"respect","multiple":"all_required","protectDone":true,"protectBlocked":true}'::jsonb
$$;
create function private.git_automation_config(p_project uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select private.git_automation_defaults() || coalesce(s.config,'{}'::jsonb)
  || jsonb_build_object('events',(private.git_automation_defaults()->'events') || coalesce(s.config->'events','{}'::jsonb))
 from (select 1) one left join public.project_git_automation s on s.project_id=p_project
$$;
create function private.git_qualifies(p_policy text,p_closing boolean,p_in_title boolean) returns boolean
language sql immutable set search_path='' as $$
 select p_policy='any_reference' or p_closing or (p_policy='branch_title' and p_in_title)
$$;
create function private.git_completion_tasks(p_policy text,p_multiple text,p_item uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(l.task_id),'{}'::uuid[]) from public.integration_task_links l
 where l.item_id=p_item and private.git_qualifies(p_policy,l.closing,l.in_title)
 and exists(select 1 from public.integration_task_links m join public.integration_items i on i.id=m.item_id
   where m.task_id=l.task_id and i.kind='merge_request' and i.state='merged' and private.git_qualifies(p_policy,m.closing,m.in_title))
 and (p_multiple='first' or not exists(select 1 from public.integration_task_links o join public.integration_items j on j.id=o.item_id
   where o.task_id=l.task_id and j.kind='merge_request' and j.state in ('open','draft') and private.git_qualifies(p_policy,o.closing,o.in_title)))
$$;
create function private.apply_git_automation(c public.integration_connections,cfg jsonb,p_trigger text,p_lifecycle text,p_tasks uuid[],p_ref text,p_url text) returns void
language plpgsql security definer set search_path='' as $$
declare target text; t public.tasks;
begin
 if not coalesce((cfg->'events'->p_trigger->>'enabled')::boolean,false) then return; end if;
 target:=cfg->'events'->p_trigger->>'status';
 for t in select x.* from public.tasks x where x.id=any(p_tasks) and x.project_id=c.project_id
  and not exists(select 1 from public.sprints s where s.id=x.sprint_id and s.status='done') order by x.id for update loop
  continue when t.status=target;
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
revoke all on function private.git_automation_defaults(),private.git_automation_config(uuid),private.git_qualifies(text,boolean,boolean),
 private.git_completion_tasks(text,text,uuid),private.apply_git_automation(public.integration_connections,jsonb,text,text,uuid[],text,text) from public,anon,authenticated;

create function public.git_automation(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_project_member(p_project) then raise exception 'project member required'; end if;
 return private.git_automation_config(p_project)||jsonb_build_object('legacy',coalesce((select legacy from public.project_git_automation where project_id=p_project),false));
end $$;
revoke all on function public.git_automation(uuid) from public,anon;
grant execute on function public.git_automation(uuid) to authenticated;

create function public.configure_git_automation(p_project uuid,p_config jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ev text; e jsonb; clean jsonb:='{}'; w uuid;
begin
 if not private.can_manage_project(p_project) then raise exception 'project manager required'; end if;
 if jsonb_typeof(p_config) is distinct from 'object' or jsonb_typeof(p_config->'events') is distinct from 'object' then raise exception 'invalid automation'; end if;
 foreach ev in array array['branch_created','draft_opened','opened','ready','pushed','merged','closed'] loop
  e:=p_config->'events'->ev;
  if jsonb_typeof(e) is distinct from 'object' or jsonb_typeof(e->'enabled') is distinct from 'boolean'
   or coalesce(e->>'status','') not in ('todo','doing','review','blocked','done') then raise exception 'invalid automation event %',ev; end if;
  clean:=clean||jsonb_build_object(ev,jsonb_build_object('enabled',e->'enabled','status',e->>'status'));
 end loop;
 if coalesce(p_config->>'completion','') not in ('closing_keywords','branch_title','any_reference')
  or coalesce(p_config->>'manual','') not in ('respect','override')
  or coalesce(p_config->>'multiple','') not in ('all_required','first')
  or jsonb_typeof(p_config->'protectDone') is distinct from 'boolean' or jsonb_typeof(p_config->'protectBlocked') is distinct from 'boolean' then raise exception 'invalid automation policy'; end if;
 select workspace_id into w from public.projects where id=p_project;
 insert into public.project_git_automation(project_id,workspace_id,config)
 values(p_project,w,jsonb_build_object('events',clean,'completion',p_config->>'completion','manual',p_config->>'manual','multiple',p_config->>'multiple',
  'protectDone',p_config->'protectDone','protectBlocked',p_config->'protectBlocked'))
 on conflict(project_id) do update set config=excluded.config,updated_at=now(),legacy=false;
 return private.git_automation_config(p_project)||jsonb_build_object('legacy',false);
end $$;
revoke all on function public.configure_git_automation(uuid,jsonb) from public,anon;
grant execute on function public.configure_git_automation(uuid,jsonb) to authenticated;

insert into public.project_git_automation(project_id,workspace_id,config,legacy)
select c.project_id,p.workspace_id,
 jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(private.git_automation_defaults(),
  '{events,branch_created,enabled}','false'),'{events,opened,enabled}',to_jsonb(c.r)),'{events,ready,enabled}',to_jsonb(c.r)),
  '{events,merged,enabled}',to_jsonb(c.d)),'{completion}','"any_reference"'),'{multiple}','"first"'),true
from (select project_id,bool_or(auto_review) r,bool_or(auto_done) d from public.integration_connections group by project_id) c
join public.projects p on p.id=c.project_id;

create or replace function public.receive_integration_event(p_id uuid,p_version integer,p_delivery text,p_digest text,p_event jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare c public.integration_connections; item public.integration_items; previous_digest text; outcome text:='ignored'; k text; eid text; occurred timestamptz;
 prev_state text; new_state text; trig text; cfg jsonb; ids uuid[];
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
  if k='branch' then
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
    insert into public.integration_task_links(item_id,task_id,project_id,workspace_id,closing,in_title)
    select item.id,t.id,c.project_id,c.workspace_id,
     upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'closingKeys','[]'::jsonb))),
     upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'titleKeys','[]'::jsonb)))
    from public.tasks t where t.project_id=c.project_id and (
     upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)))
     or exists(select 1 from public.integration_task_links l join public.integration_items i on i.id=l.item_id
       where l.task_id=t.id and i.connection_id=c.id and ((item.sha is not null and i.sha=item.sha)
        or (i.kind='merge_request' and i.external_id=p_event->>'relatedMergeRequestId')))
    ) on conflict(item_id,task_id) do update set closing=excluded.closing,in_title=excluded.in_title where k='merge_request';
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
      when new_state='open' and (prev_state is null or prev_state='closed') then 'opened'
      when new_state='open' and prev_state='open' and coalesce((p_event->>'pushed')::boolean,false) then 'pushed'
      else null end;
     if trig is not null then
      cfg:=private.git_automation_config(c.project_id);
      if trig='merged' then ids:=private.git_completion_tasks(cfg->>'completion',cfg->>'multiple',item.id);
      else select coalesce(array_agg(l.task_id),'{}'::uuid[]) into ids from public.integration_task_links l where l.item_id=item.id; end if;
      perform private.apply_git_automation(c,cfg,trig,item.id::text,ids,item.external_id,item.url);
     end if;
    end if;
   end if;
  end if;
 end if;
 insert into public.integration_deliveries(connection_id,delivery_id,digest,project_id,workspace_id,outcome) values(c.id,p_delivery,p_digest,c.project_id,c.workspace_id,outcome);
 update public.integration_connections set last_received_at=now(),last_outcome=outcome where id=c.id;
 return outcome;
end $$;
revoke all on function public.receive_integration_event(uuid,integer,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.receive_integration_event(uuid,integer,text,text,jsonb) to service_role;
