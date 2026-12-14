create table public.integration_connections (
 id uuid primary key, project_id uuid not null references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 provider text not null check(provider in ('gitlab')),
 base_url text not null, repository_id text not null, repository_path text not null,
 auth_mode text not null check(auth_mode in ('signing','secret')),
 credential_version integer not null default 1, configured boolean not null default false,
 enabled boolean not null default true, auto_review boolean not null default true, auto_done boolean not null default true,
 last_received_at timestamptz, last_outcome text,
 created_at timestamptz not null default now(),
 unique(project_id,provider,base_url,repository_id)
);
create table private.integration_credentials (
 connection_id uuid primary key references public.integration_connections(id) on delete cascade,
 ciphertext text not null
);
revoke all on private.integration_credentials from public,anon,authenticated;
alter table private.integration_credentials enable row level security;

create table public.integration_items (
 id uuid primary key default gen_random_uuid(),
 connection_id uuid not null references public.integration_connections(id) on delete cascade,
 project_id uuid not null references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 kind text not null check(kind in ('merge_request','pipeline','deployment')), external_id text not null,
 url text not null, state text not null, review text, environment text, sha text, related_merge_request_id text,
 occurred_at timestamptz not null, unique(connection_id,kind,external_id)
);
create table public.integration_task_links (
 item_id uuid not null references public.integration_items(id) on delete cascade,
 task_id uuid not null references public.tasks(id) on delete cascade,
 project_id uuid not null references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 primary key(item_id,task_id)
);
create table public.integration_deliveries (
 connection_id uuid not null references public.integration_connections(id) on delete cascade,
 delivery_id text not null, digest text not null,
 project_id uuid not null references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 outcome text not null, received_at timestamptz not null default now(),
 primary key(connection_id,delivery_id)
);
create index integration_items_project on public.integration_items(project_id,occurred_at desc);
create index integration_items_sha on public.integration_items(connection_id,sha) where sha is not null;
create index integration_links_task on public.integration_task_links(task_id);
create index integration_connections_workspace on public.integration_connections(workspace_id);

create function private.integration_parent_scope() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid; wid uuid;
begin
 if tg_table_name='integration_task_links' then
  select project_id,workspace_id into pid,wid from public.integration_items where id=new.item_id;
  if not exists(select 1 from public.tasks where id=new.task_id and project_id=pid and workspace_id=wid) then raise exception 'integration task scope mismatch'; end if;
 else
  select project_id,workspace_id into pid,wid from public.integration_connections where id=new.connection_id;
 end if;
 if new.project_id is distinct from pid or new.workspace_id is distinct from wid then raise exception 'integration parent scope mismatch'; end if;
 return new;
end $$;
revoke all on function private.integration_parent_scope() from public,anon,authenticated;
create trigger b_integration_parent before insert or update on public.integration_items for each row execute function private.integration_parent_scope();
create trigger b_integration_parent before insert or update on public.integration_task_links for each row execute function private.integration_parent_scope();
create trigger b_integration_parent before insert or update on public.integration_deliveries for each row execute function private.integration_parent_scope();

do $$ declare tab text; begin
 foreach tab in array array['integration_connections','integration_items','integration_task_links','integration_deliveries'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated',tab);
  execute format('grant all on public.%I to service_role',tab);
  execute format('create trigger a_tenant before insert or update on public.%I for each row execute function private.tenant_row()',tab);
  execute format('create policy tenant_boundary on public.%I as restrictive for all to authenticated using (private.workspace_member(workspace_id)) with check(private.workspace_member(workspace_id))',tab);
  if tab <> 'integration_deliveries' then
   execute format('grant select on public.%I to authenticated',tab);
   execute format('create policy integration_read on public.%I for select to authenticated using(private.is_project_member(project_id))',tab);
  end if;
 end loop;
end $$;

create function public.configure_integration(
 p_id uuid,p_project uuid,p_provider text,p_base text,p_repository text,p_path text,p_mode text,
 p_secret text,p_version integer,p_enabled boolean,p_review boolean,p_done boolean
) returns public.integration_connections
language plpgsql security definer set search_path='' as $$
declare c public.integration_connections; w uuid;
begin
 if not private.can_manage_project(p_project) then raise exception 'project manager required'; end if;
 if p_provider<>'gitlab' or p_mode not in ('signing','secret') or p_repository !~ '^[1-9][0-9]{0,15}$'
 or length(p_base)>256 or p_base !~ '^https://[^/]+$' or length(p_path)>256 or p_path !~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
 then raise exception 'invalid connection'; end if;
 if p_secret is not null and (length(p_secret)>4096 or p_secret !~ '^v1\.') then raise exception 'invalid protected secret'; end if;
 select * into c from public.integration_connections where id=p_id for update;
 if found then
  if c.project_id<>p_project or c.provider<>p_provider or c.base_url<>p_base or c.repository_id<>p_repository or c.repository_path<>p_path then raise exception 'connection identity is immutable'; end if;
  if c.credential_version is distinct from p_version then raise exception 'connection changed; reload'; end if;
  if not p_enabled or (p_mode<>c.auth_mode and p_secret is null) then delete from private.integration_credentials where connection_id=p_id; end if;
  update public.integration_connections set auth_mode=p_mode,enabled=p_enabled,auto_review=p_review,auto_done=p_done,credential_version=credential_version+1,
   last_received_at=case when p_secret is not null or not p_enabled or not c.enabled or p_mode<>c.auth_mode then null else last_received_at end,
   last_outcome=case when p_secret is not null or not p_enabled or not c.enabled or p_mode<>c.auth_mode then null else last_outcome end
  where id=p_id;
 else
  if p_version<>0 then raise exception 'connection not found'; end if;
  select workspace_id into w from public.projects where id=p_project;
  insert into public.integration_connections(id,project_id,workspace_id,provider,base_url,repository_id,repository_path,auth_mode,enabled,auto_review,auto_done)
  values(p_id,p_project,w,p_provider,p_base,p_repository,p_path,p_mode,p_enabled,p_review,p_done);
 end if;
 if p_secret is not null and p_enabled then
  insert into private.integration_credentials(connection_id,ciphertext) values(p_id,p_secret)
  on conflict(connection_id) do update set ciphertext=excluded.ciphertext;
 end if;
 update public.integration_connections set configured=exists(select 1 from private.integration_credentials where connection_id=p_id) where id=p_id returning * into c;
 return c;
end $$;
revoke all on function public.configure_integration(uuid,uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon;
grant execute on function public.configure_integration(uuid,uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to authenticated;

create function public.integration_webhook_credentials(p_id uuid) returns jsonb
language sql security definer set search_path='' as $$
 select to_jsonb(c)||jsonb_build_object('ciphertext',s.ciphertext) from public.integration_connections c
 join private.integration_credentials s on s.connection_id=c.id where c.id=p_id and c.enabled
$$;
revoke all on function public.integration_webhook_credentials(uuid) from public,anon,authenticated;
grant execute on function public.integration_webhook_credentials(uuid) to service_role;

create function public.receive_integration_event(p_id uuid,p_version integer,p_delivery text,p_digest text,p_event jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare c public.integration_connections; item public.integration_items; previous_digest text; outcome text:='ignored'; k text; eid text; occurred timestamptz; new_status text;
begin
 select * into c from public.integration_connections where id=p_id and enabled and configured for update;
 if not found or c.credential_version is distinct from p_version then raise exception 'connection disabled or changed'; end if;
 if length(p_delivery)>200 or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid receipt'; end if;
 select digest into previous_digest from public.integration_deliveries where connection_id=p_id and delivery_id=p_delivery;
 if found then
  if previous_digest<>p_digest then raise exception 'conflicting delivery'; end if;
  return 'duplicate';
 end if;
 if p_event is not null then
  k:=p_event->>'kind';eid:=p_event->>'externalId';occurred:=(p_event->>'occurredAt')::timestamptz;
  if k not in ('merge_request','pipeline','deployment') or eid !~ '^[1-9][0-9]{0,15}$' or occurred>now()+interval '5 minutes'
   or left(p_event->>'url',length(c.base_url||'/'||c.repository_path||'/-/'))<>c.base_url||'/'||c.repository_path||'/-/' then raise exception 'invalid normalized event'; end if;
  select * into item from public.integration_items where connection_id=p_id and kind=k and external_id=eid for update;
  if found and (occurred<item.occurred_at or (item.state='merged' and k='merge_request' and p_event->>'state'<>'merged')
   or (k in ('pipeline','deployment') and occurred=item.occurred_at and item.state in ('passed','failed','canceled','skipped') and p_event->>'state' in ('running','pending','manual'))) then outcome:='stale';
  else
   insert into public.integration_items(connection_id,project_id,workspace_id,kind,external_id,url,state,review,environment,sha,related_merge_request_id,occurred_at)
   values(c.id,c.project_id,c.workspace_id,k,eid,p_event->>'url',p_event->>'state',p_event->>'review',p_event->>'environment',p_event->>'sha',p_event->>'relatedMergeRequestId',occurred)
   on conflict(connection_id,kind,external_id) do update set state=excluded.state,review=coalesce(excluded.review,public.integration_items.review),environment=excluded.environment,sha=coalesce(excluded.sha,public.integration_items.sha),related_merge_request_id=coalesce(excluded.related_merge_request_id,public.integration_items.related_merge_request_id),occurred_at=excluded.occurred_at
   returning * into item;
   insert into public.integration_task_links(item_id,task_id,project_id,workspace_id)
   select item.id,t.id,c.project_id,c.workspace_id from public.tasks t where t.project_id=c.project_id and (
    upper(t.key) in (select jsonb_array_elements_text(coalesce(p_event->'taskKeys','[]'::jsonb)))
    or exists(select 1 from public.integration_task_links l join public.integration_items i on i.id=l.item_id
      where l.task_id=t.id and i.connection_id=c.id and ((item.sha is not null and i.sha=item.sha)
       or (i.kind='merge_request' and i.external_id=p_event->>'relatedMergeRequestId')))
   ) on conflict do nothing;
   -- Backfill related events that arrived before the merge request or its task link.
   insert into public.integration_task_links(item_id,task_id,project_id,workspace_id)
   select other.id,l.task_id,c.project_id,c.workspace_id from public.integration_items other
   join public.integration_task_links l on l.item_id=item.id
   where other.connection_id=c.id and ((item.sha is not null and other.sha=item.sha)
    or (item.kind='merge_request' and other.related_merge_request_id=item.external_id)) on conflict do nothing;
   outcome:=case when exists(select 1 from public.integration_task_links where item_id=item.id) then 'processed' else 'unmatched' end;
   new_status:=case when k='merge_request' and item.state='merged' and c.auto_done then 'done'
     when k='merge_request' and item.state='open' and c.auto_review then 'review' else null end;
   if new_status is not null then
    with changed as (update public.tasks t set status=new_status,done_at=case when new_status='done' then now() else t.done_at end,revision=t.revision+1
    where t.project_id=c.project_id and exists(select 1 from public.integration_task_links l where l.item_id=item.id and l.task_id=t.id)
    and (new_status='done' and t.status<>'done' or new_status='review' and t.status in ('todo','doing'))
    and not exists(select 1 from public.sprints s where s.id=t.sprint_id and s.status='done') returning t.id)
    insert into public.activity(task_id,actor_id,kind,meta,workspace_id)
    select id,null,'status',jsonb_build_object('status',new_status),c.workspace_id from changed;
   end if;
  end if;
 end if;
 insert into public.integration_deliveries(connection_id,delivery_id,digest,project_id,workspace_id,outcome) values(c.id,p_delivery,p_digest,c.project_id,c.workspace_id,outcome);
 update public.integration_connections set last_received_at=now(),last_outcome=outcome where id=c.id;
 return outcome;
end $$;
revoke all on function public.receive_integration_event(uuid,integer,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.receive_integration_event(uuid,integer,text,text,jsonb) to service_role;
