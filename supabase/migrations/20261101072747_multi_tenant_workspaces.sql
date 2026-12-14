create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  is_default boolean not null default false,
  revision bigint not null default 1
);
create unique index one_default_workspace on public.workspaces(is_default) where is_default;
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id),
  user_id uuid not null references public.profiles(id),
  role text not null default 'member' check(role in ('owner','admin','member')),
  status text not null default 'active' check(status in ('active','removed')),
  title text not null default '',
  capacity integer not null default 8 check(capacity >= 0),
  work_status text not null default 'available',
  created_at timestamptz not null default now(),
  primary key(workspace_id,user_id)
);
create index workspace_members_user on public.workspace_members(user_id,workspace_id) where status='active';
create table public.workspace_project_removals (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key(project_id,user_id)
);
do $$
declare w uuid; t text; before_hash text; after_hash text;
begin
  if exists(select 1 from public.profiles) and not exists(select 1 from public.profiles where active and is_super_admin) then
    raise exception 'Workspace migration requires an active existing super administrator';
  end if;
  insert into public.workspaces(name,is_default,created_by)
    values('MKTB',true,(select id from public.profiles where active and is_super_admin order by created_at,id limit 1)) returning id into w;
  insert into public.workspace_members(workspace_id,user_id,role,status,title,capacity,work_status)
    select w,id,case when is_super_admin then 'owner' when is_admin then 'admin' else 'member' end,
      case when active then 'active' else 'removed' end,title,capacity,work_status from public.profiles;
  foreach t in array array['projects','invitations','project_members','sprints','sprint_capacity','tasks','subtasks','task_links','comments','activity','nudges','meetings','meeting_participants','project_key_grants','content_tombstones','poker_sessions'] loop
    execute format('select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,''[]'')) from public.%I r',t) into before_hash;
    execute format('alter table public.%I add column workspace_id uuid',t);
    -- Bypass revision/content triggers only inside this transactional metadata backfill.
    execute format('alter table public.%I disable trigger user',t);
    execute format('update public.%I set workspace_id=$1',t) using w;
    execute format('alter table public.%I enable trigger user',t);
    execute format('alter table public.%I alter column workspace_id set not null',t);
    execute format('alter table public.%I add foreign key(workspace_id) references public.workspaces(id)',t);
    execute format('create index on public.%I(workspace_id)',t);
    execute format('select md5(coalesce(jsonb_agg(to_jsonb(r)-''workspace_id'' order by (to_jsonb(r)-''workspace_id'')::text)::text,''[]'')) from public.%I r',t) into after_hash;
    if before_hash is distinct from after_hash then raise exception 'migration changed existing data in %',t; end if;
  end loop;
end $$;
alter table public.projects add unique(id,workspace_id);
alter table public.tasks add unique(id,workspace_id);
alter table public.sprints add unique(id,workspace_id);
alter table public.meetings add unique(id,workspace_id);
do $$ declare t text; begin
  foreach t in array array['project_members','sprints','tasks','meetings','project_key_grants','content_tombstones','poker_sessions'] loop
    execute format('alter table public.%I add foreign key(project_id,workspace_id) references public.projects(id,workspace_id)',t);
  end loop;
  foreach t in array array['subtasks','task_links','comments','activity','nudges','poker_sessions'] loop
    execute format('alter table public.%I add foreign key(task_id,workspace_id) references public.tasks(id,workspace_id)',t);
  end loop;
end $$;
alter table public.tasks add foreign key(sprint_id,workspace_id) references public.sprints(id,workspace_id);
alter table public.sprint_capacity add foreign key(sprint_id,workspace_id) references public.sprints(id,workspace_id);
alter table public.meeting_participants add foreign key(meeting_id,workspace_id) references public.meetings(id,workspace_id);
alter table public.project_members add foreign key(workspace_id,user_id) references public.workspace_members(workspace_id,user_id);
alter table public.invitations add column token_hash text;
alter table public.invitations add column workspace_role text not null default 'member' check(workspace_role in ('admin','member'));
alter table public.invitations add column legacy boolean not null default false;
update public.invitations set legacy=true;
create unique index invitation_token on public.invitations(token_hash) where token_hash is not null;

create function private.workspace_member(w uuid, u uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.workspace_members m join public.profiles p on p.id=m.user_id
 where m.workspace_id=w and m.user_id=u and m.status='active' and p.active)
$$;
create function private.workspace_role(w uuid) returns text
language sql stable security definer set search_path='' as $$
 select role from public.workspace_members where workspace_id=w and user_id=auth.uid() and private.workspace_member(w)
$$;
create function private.workspace_admin(w uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(private.workspace_role(w),'') in ('owner','admin')
$$;
create or replace function private.is_project_member(pid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select private.is_active_member() and exists(select 1 from public.projects p where p.id=pid and private.workspace_member(p.workspace_id)
  and not exists(select 1 from public.workspace_project_removals r where r.project_id=pid and r.user_id=auth.uid())
  and (private.workspace_admin(p.workspace_id) or exists(select 1 from public.project_members m where m.project_id=pid and m.user_id=auth.uid())))
$$;
create or replace function private.can_manage_project(pid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select private.is_project_member(pid) and exists(select 1 from public.projects p where p.id=pid and (private.workspace_admin(p.workspace_id)
  or exists(select 1 from public.project_members m where m.project_id=pid and m.user_id=auth.uid() and m.role='supervisor')))
$$;
create or replace function private.is_admin() returns boolean language sql stable set search_path='' as $$ select false $$;
create function private.shared_workspace(u uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select private.is_active_account() and (u=auth.uid() or exists(select 1 from public.workspace_members m
 where m.user_id=u and m.status='active' and private.workspace_member(m.workspace_id)))
$$;
create function private.public_key_visible(u uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select private.shared_workspace(u) or exists(select 1 from public.project_members m
 where m.user_id=u and private.is_project_member(m.project_id))
$$;
create or replace function private.can_see_meeting(mid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.meetings m left join public.projects p on p.id=m.project_id
  where m.id=mid and private.workspace_member(m.workspace_id) and case
   when p.encrypted then exists(select 1 from public.project_members pm where pm.project_id=m.project_id and pm.user_id=auth.uid())
    and not exists(select 1 from public.workspace_project_removals r where r.project_id=m.project_id and r.user_id=auth.uid())
   else private.workspace_admin(m.workspace_id) or m.created_by=auth.uid()
    or exists(select 1 from public.meeting_participants x where x.meeting_id=mid and x.user_id=auth.uid())
  end)
$$;

create function private.tenant_row() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb:=to_jsonb(new); prev jsonb; w uuid; pid uuid; u uuid; col text;
begin
  if tg_op='UPDATE' then
    prev:=to_jsonb(old);
    if r->>'workspace_id' is distinct from prev->>'workspace_id' then raise exception 'workspace is immutable'; end if;
  end if;
  -- Top-level rows from clients released before tenancy omit workspace_id: use the caller's only workspace.
  if tg_table_name in ('projects','meetings') and new.workspace_id is null and r->>'project_id' is null then new.workspace_id:=private.sole_workspace(); r:=to_jsonb(new); end if;
  if tg_table_name in ('projects','invitations') then w:=new.workspace_id;
  elsif r ? 'task_id' then select workspace_id,project_id into w,pid from public.tasks where id=(r->>'task_id')::uuid;
  elsif r ? 'meeting_id' then select workspace_id,project_id into w,pid from public.meetings where id=(r->>'meeting_id')::uuid;
  elsif tg_table_name='sprint_capacity' then select workspace_id,project_id into w,pid from public.sprints where id=new.sprint_id;
  elsif r->>'project_id' is not null then pid:=(r->>'project_id')::uuid; select workspace_id into w from public.projects where id=pid;
  else w:=new.workspace_id;
  end if;
  if w is null or (new.workspace_id is not null and new.workspace_id<>w) then raise exception 'invalid workspace parent'; end if;
  new.workspace_id:=w;
  perform 1 from public.workspaces where id=w for share;
  if tg_table_name='tasks' and r->>'sprint_id' is not null and not exists(select 1 from public.sprints s where s.id=(r->>'sprint_id')::uuid and s.project_id=(r->>'project_id')::uuid) then raise exception 'sprint belongs to another project'; end if;
  foreach col in array array['user_id','assignee_id','to_id','recipient_user_id','created_by','from_id','author_id','actor_id'] loop
    if r->>col is not null and (tg_op='INSERT' or r->>col is distinct from prev->>col) then
      u:=(r->>col)::uuid;
      if not private.workspace_member(w,u) then raise exception 'active workspace member required'; end if;
      if pid is not null and tg_table_name not in ('project_members','meeting_participants') and col in ('user_id','assignee_id','recipient_user_id','to_id','from_id','author_id','actor_id') and (not exists(select 1 from public.project_members where project_id=pid and user_id=u)
        or exists(select 1 from public.workspace_project_removals where project_id=pid and user_id=u)) then raise exception 'active project recipient required'; end if;
    end if;
  end loop;
  if r ? 'contributor_ids' and (tg_op='INSERT' or r->'contributor_ids' is distinct from prev->'contributor_ids') then
    for u in select value::uuid from jsonb_array_elements_text(r->'contributor_ids') loop
      if not private.workspace_member(w,u) or not exists(select 1 from public.project_members where project_id=pid and user_id=u) or exists(select 1 from public.workspace_project_removals where project_id=pid and user_id=u) then raise exception 'invalid contributor'; end if;
    end loop;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['projects','invitations','project_members','sprints','sprint_capacity','tasks','subtasks','task_links','comments','activity','nudges','meetings','meeting_participants','project_key_grants','content_tombstones','poker_sessions'] loop
    execute format('create trigger a_tenant before insert or update on public.%I for each row execute function private.tenant_row()',t);
    execute format('create policy tenant_boundary on public.%I as restrictive for all to authenticated using(private.workspace_member(workspace_id)) with check(private.workspace_member(workspace_id))',t);
  end loop;
end $$;
create policy tenant_directory on public.profiles as restrictive for select to authenticated using(private.shared_workspace(id));
create policy tenant_keys on public.user_keys as restrictive for select to authenticated using(private.public_key_visible(user_id));
create policy tenant_devices on public.user_devices as restrictive for select to authenticated using(private.public_key_visible(user_id));

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_project_removals enable row level security;
revoke all on public.workspaces,public.workspace_members,public.workspace_project_removals from anon,authenticated;
grant select on public.workspaces,public.workspace_members,public.workspace_project_removals to authenticated;
grant update(title,capacity,work_status) on public.workspace_members to authenticated;
create policy workspace_read on public.workspaces for select to authenticated using(private.workspace_member(id));
create policy members_read on public.workspace_members for select to authenticated using(user_id=auth.uid() or private.workspace_member(workspace_id));
create policy member_details on public.workspace_members for update to authenticated using(user_id=auth.uid() and private.workspace_member(workspace_id)) with check(user_id=auth.uid() and private.workspace_member(workspace_id));
create policy removals_read on public.workspace_project_removals for select to authenticated using(private.is_project_member(project_id));
revoke all on public.invitations from anon,authenticated;

create function public.create_workspace(workspace_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare w uuid;
begin
 if not private.is_active_member() then raise exception 'active account required'; end if;
 insert into public.workspaces(name,created_by) values(btrim(workspace_name),auth.uid()) returning id into w;
 insert into public.workspace_members(workspace_id,user_id,role) values(w,auth.uid(),'owner');
 return w;
end $$;
create function public.rename_workspace(w uuid, workspace_name text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'workspace admin required'; end if;
 update public.workspaces set name=btrim(workspace_name),revision=revision+1 where id=w;
end $$;
create function public.manage_workspace_member(w uuid, target uuid, new_role text default null, remove_member boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare actor_role text; old_role text; p record;
begin
 perform 1 from public.workspaces where id=w for update;
 actor_role:=private.workspace_role(w);
 select role into old_role from public.workspace_members where workspace_id=w and user_id=target and status='active' for update;
 if old_role is null or actor_role is null or (actor_role<>'owner' and not(actor_role='admin' and old_role='member' and remove_member)) then raise exception 'forbidden'; end if;
 if not remove_member and (new_role is null or new_role not in ('owner','admin','member')) then raise exception 'invalid role'; end if;
 if old_role='owner' and (remove_member or new_role<>'owner') and not exists(select 1 from public.workspace_members where workspace_id=w and user_id<>target and role='owner' and status='active' and private.workspace_member(w,user_id)) then raise exception 'last owner'; end if;
 if remove_member then
   update public.workspace_members set status='removed' where workspace_id=w and user_id=target;
   for p in select id,encrypted from public.projects where workspace_id=w and id in(select project_id from public.project_members where user_id=target) order by id for update loop
     insert into public.workspace_project_removals(project_id,user_id) values(p.id,target) on conflict do nothing;
     delete from public.project_key_grants where project_id=p.id and recipient_user_id=target;
     if p.encrypted then update public.projects set rotation_required=true,revision=revision+1 where id=p.id; end if;
   end loop;
 else update public.workspace_members set role=new_role where workspace_id=w and user_id=target;
 end if;
 update public.workspaces set revision=revision+1 where id=w;
end $$;

create function private.default_workspace() returns uuid language sql stable security definer set search_path='' as $$
 select id from public.workspaces where is_default
$$;
revoke all on function private.default_workspace() from public,anon,authenticated;
alter table public.invitations alter column workspace_id set default private.default_workspace();

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
declare inv public.invitations; is_super boolean:=lower(new.email)=public.super_admin_email();
begin
 select * into inv from public.invitations where email=lower(new.email) and kind='invite' and status='pending' and token_hash is null
  order by created_at desc limit 1;
 insert into public.profiles(id,email,full_name,is_admin,is_super_admin)
  values(new.id,lower(new.email),coalesce(new.raw_user_meta_data->>'full_name',''),is_super,is_super);
 -- A fresh installation: the platform super administrator takes ownership of the default workspace when it
 -- has no active owner (never displacing one), so the first organization is administrable.
 if is_super and not exists(select 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
   where w.is_default and m.role='owner' and m.status='active') then
   insert into public.workspace_members(workspace_id,user_id,role) select id,new.id,'owner' from public.workspaces where is_default
    on conflict(workspace_id,user_id) do update set role='owner',status='active';
   update public.workspaces set created_by=coalesce(created_by,new.id) where is_default;
 end if;
 if inv.id is not null then
   insert into public.workspace_members(workspace_id,user_id,role) values(inv.workspace_id,new.id,case when inv.grant_admin then 'admin' else 'member' end)
    on conflict(workspace_id,user_id) do nothing;
   insert into public.project_members(project_id,user_id,role)
    select (x->>'projectId')::uuid,new.id,coalesce(x->>'role','developer') from jsonb_array_elements(inv.projects) x
    where exists(select 1 from public.projects p where p.id=(x->>'projectId')::uuid and p.security_manifest is null and p.workspace_id=inv.workspace_id)
   on conflict do nothing;
 end if;
 return new;
end $$;
create or replace function public.close_invitation_on_onboarded() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.onboarded and not old.onboarded then
   update public.invitations set status='accepted',accepted_at=now() where email=new.email and kind='invite' and status='pending' and token_hash is null;
 end if;
 return new;
end $$;

alter publication supabase_realtime set (publish='insert,update');
create table public.workspace_deletions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id),
  table_name text not null,
  old_key jsonb not null,
  project_id uuid,
  deleted_at timestamptz not null default now()
);
create index workspace_deletions_recent on public.workspace_deletions(workspace_id,deleted_at);
alter table public.workspace_deletions enable row level security;
revoke all on public.workspace_deletions from anon,authenticated;
grant select on public.workspace_deletions to authenticated;
create policy deletions_read on public.workspace_deletions for select to authenticated using(
  private.workspace_member(workspace_id) and (project_id is null or private.is_project_member(project_id)
  or (table_name='project_members' and old_key->>'user_id'=auth.uid()::text)));
create function private.log_workspace_deletion() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb:=to_jsonb(old); k jsonb; pid uuid;
begin
 if tg_table_name in ('project_members','sprint_capacity','meeting_participants') then
   k:=jsonb_strip_nulls(jsonb_build_object('project_id',r->'project_id','sprint_id',r->'sprint_id','meeting_id',r->'meeting_id','user_id',r->'user_id'));
 else k:=jsonb_build_object('id',r->'id'); end if;
 if tg_table_name='projects' then pid:=null;
 elsif r ? 'task_id' then select project_id into pid from public.tasks where id=(r->>'task_id')::uuid;
   -- Parent task already gone (cascade): its own deletion event removes the children.
   if pid is null then return null; end if;
 elsif tg_table_name='sprint_capacity' then select project_id into pid from public.sprints where id=old.sprint_id;
   if pid is null then return null; end if;
 elsif tg_table_name='meeting_participants' then
   if not exists(select 1 from public.meetings where id=old.meeting_id) then return null; end if;
   select project_id into pid from public.meetings where id=old.meeting_id;
 else pid:=(r->>'project_id')::uuid; end if;
 insert into public.workspace_deletions(workspace_id,table_name,old_key,project_id) values(old.workspace_id,tg_table_name,k,pid);
 -- The log only bridges live sessions; reconnecting clients reload fully.
 delete from public.workspace_deletions where workspace_id=old.workspace_id and deleted_at<now()-interval '1 day';
 return null;
end $$;
do $$ declare t text; begin
 foreach t in array array['projects','project_members','sprints','sprint_capacity','tasks','subtasks','task_links','comments','activity','nudges','meetings','meeting_participants'] loop
  execute format('create trigger log_deletion after delete on public.%I for each row execute function private.log_workspace_deletion()',t);
 end loop;
end $$;
alter publication supabase_realtime add table public.workspace_members,public.workspace_deletions;

revoke all on function private.workspace_member(uuid,uuid),private.workspace_role(uuid),private.workspace_admin(uuid),private.shared_workspace(uuid),private.public_key_visible(uuid),private.tenant_row(),private.log_workspace_deletion() from public,anon,authenticated;
grant execute on function private.workspace_member(uuid,uuid),private.workspace_role(uuid),private.workspace_admin(uuid),private.shared_workspace(uuid),private.public_key_visible(uuid) to authenticated;
revoke all on function public.create_workspace(text),public.rename_workspace(uuid,text),public.manage_workspace_member(uuid,uuid,text,boolean) from public,anon;
grant execute on function public.create_workspace(text),public.rename_workspace(uuid,text),public.manage_workspace_member(uuid,uuid,text,boolean) to authenticated;

create function private.commit_workspace_project(operation_id uuid,payload jsonb,w uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid:=(select auth.uid()); pid uuid:=(payload->>'projectId')::uuid;
  prior public.projects; patched public.projects; receipt private.security_operations;
  m jsonb:=payload->'policy'; member_id uuid; g jsonb; directory jsonb;
  is_new boolean; removed boolean; required_epoch integer; result jsonb; device jsonb;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=commit_workspace_project.operation_id;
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
    if not private.workspace_member(w,member_id) or not exists(select 1 from public.profiles where id=member_id and active and onboarded) then raise exception 'active project members required'; end if;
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
    insert into public.projects(id,name,created_by,encrypted,key_version,security_manifest,workspace_id)
      values(pid,coalesce(payload->'patch'->>'name',''),who,(m->>'encrypted')::boolean,required_epoch,m,w) returning * into prior;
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

revoke all on function private.commit_workspace_project(uuid,jsonb,uuid) from public,anon,authenticated;
create or replace function public.commit_project_transition(operation_id uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w uuid; pid uuid:=(payload->>'projectId')::uuid; result jsonb;
begin
 select workspace_id into w from public.projects where id=pid;
 if payload ? 'workspaceId' and w is not null and payload->>'workspaceId' is distinct from w::text then raise exception 'project belongs to another workspace'; end if;
 -- Clients released before tenancy omit workspaceId: an existing project names its workspace, and a new
 -- project goes to the caller's only workspace. Their pre-migration receipts were normalized the same way.
 w:=coalesce(w,(payload->>'workspaceId')::uuid,private.sole_workspace());
 if w is null then raise exception 'workspace-aware client required'; end if;
 payload:=payload||jsonb_build_object('workspaceId',w);
 -- Serialize removal against project transitions, including receipt replay.
 perform 1 from public.workspaces where id=w for update;
 if not private.workspace_member(w) or not private.is_active_member() then raise exception 'workspace membership required'; end if;
 -- An exact retry of a committed transition returns its receipt first, as main does; it changes nothing.
 if exists(select 1 from private.security_operations o where o.actor=auth.uid() and o.operation_id=commit_project_transition.operation_id and o.kind='project') then
   return private.commit_workspace_project(operation_id,payload,w);
 end if;
 if exists(select 1 from public.projects where id=pid) and not private.can_manage_project(pid) then raise exception 'project supervisor required'; end if;
 if exists(select 1 from public.workspace_project_removals r where r.project_id=pid and payload->'policy'->'members' ? r.user_id::text) then raise exception 'complete pending member removals'; end if;
 result:=private.commit_workspace_project(operation_id,payload,w);
 delete from public.workspace_project_removals where project_id=pid;
 return result;
end $$;

create function private.workspace_receipt(op uuid,w uuid,steps jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select private.workspace_member(w) and exists(select 1 from private.security_operations where actor=auth.uid() and operation_id=op
 and kind='records' and request=jsonb_build_object('workspaceId',w,'steps',steps))
$$;
revoke all on function private.workspace_receipt(uuid,uuid,jsonb) from public,anon;
grant execute on function private.workspace_receipt(uuid,uuid,jsonb) to authenticated;
create function public.commit_workspace_records(operation_id uuid,w uuid,steps jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare step jsonb; tab text; action text; cols text; vals text; assignments text; affected integer; current_ids jsonb; parent_col text; replacement jsonb;
begin
  if jsonb_typeof(steps) is distinct from 'array' or jsonb_array_length(steps)>1000 then raise exception 'invalid record bundle'; end if;
  if not private.workspace_member(w) then raise exception 'workspace membership required'; end if;
  -- An exact retry of a committed operation is acknowledged first, as before tenancy, even when its rows
  -- have since changed; workspace_receipt re-checks workspace and project access.
  if private.workspace_receipt(operation_id,w,steps) then return '{"ok":true}'::jsonb; end if;
  for step in select value from jsonb_array_elements(steps) loop
    tab:=step->>'table';
    if tab not in ('tasks','subtasks','task_links','sprints','comments','activity','nudges','meetings','sprint_capacity','meeting_participants','content_tombstones') then raise exception 'invalid table'; end if;
    if step->>'action'='insert' then
      if step->'row'->>'workspace_id' is distinct from w::text then raise exception 'workspace required'; end if;
    elsif step->>'action' in ('update','delete') then
      execute format('select count(*) from public.%I where id=$1 and workspace_id=$2',tab) into affected using (step->>'id')::uuid,w;
      if affected<>1 then raise exception 'workspace record access denied'; end if;
      if step->'row' ? 'workspace_id' and step->'row'->>'workspace_id' is distinct from w::text then raise exception 'workspace is immutable'; end if;
    else
      if tab in ('subtasks','task_links') then
        select count(*) into affected from public.tasks where id=(step->>'parentId')::uuid and workspace_id=w;
      elsif tab='sprint_capacity' then
        select count(*) into affected from public.sprints where id=(step->>'parentId')::uuid and workspace_id=w;
      elsif tab='meeting_participants' then
        select count(*) into affected from public.meetings where id=(step->>'parentId')::uuid and workspace_id=w;
      else raise exception 'invalid collection'; end if;
      if affected<>1 and not exists(select 1 from jsonb_array_elements(steps) ins where ins->>'action'='insert'
        and ins->>'table'=case tab when 'sprint_capacity' then 'sprints' when 'meeting_participants' then 'meetings' else 'tasks' end
        and ins->'row'->>'id'=step->>'parentId' and ins->'row'->>'workspace_id'=w::text) then raise exception 'workspace parent access denied'; end if;
    end if;
  end loop;
  if private.begin_record_bundle(operation_id,jsonb_build_object('workspaceId',w,'steps',steps)) then return '{"ok":true}'::jsonb; end if;
  for step in select value from jsonb_array_elements(steps) loop
    tab:=step->>'table';action:=step->>'action';
    if tab not in ('tasks','subtasks','task_links','sprints','comments','activity','nudges','meetings','sprint_capacity','meeting_participants','content_tombstones') then raise exception 'invalid bundle table'; end if;
    if action='assert_children' then
      if tab not in ('subtasks','task_links') then raise exception 'invalid child collection'; end if;
      -- Parent lock conflicts with new child FK checks while the collection is replaced.
      perform 1 from public.tasks where id=(step->>'parentId')::uuid for update;
      execute format('select coalesce(jsonb_agg(id::text order by id),''[]''::jsonb) from public.%I where task_id=$1',tab) into current_ids using (step->>'parentId')::uuid;
      if current_ids is distinct from step->'expectedIds' then raise sqlstate 'PT409' using message='child collection changed'; end if;
    elsif action='replace_composite' then
      if tab='sprint_capacity' then
        parent_col:='sprint_id';
        perform 1 from public.sprints where id=(step->>'parentId')::uuid for update;
      elsif tab='meeting_participants' then
        parent_col:='meeting_id';
        perform 1 from public.meetings where id=(step->>'parentId')::uuid for update;
      else raise exception 'invalid composite collection'; end if;
      execute format('select coalesce(jsonb_agg(to_jsonb(r) order by user_id),''[]''::jsonb) from public.%I r where %I=$1',tab,parent_col) into current_ids using (step->>'parentId')::uuid;
      if current_ids is distinct from step->'expectedRows' then raise sqlstate 'PT409' using message='collection changed'; end if;
      execute format('delete from public.%I where %I=$1',tab,parent_col) using (step->>'parentId')::uuid;
      get diagnostics affected=row_count;
      if affected<>jsonb_array_length(current_ids) then raise exception 'collection access revoked'; end if;
      for replacement in select value from jsonb_array_elements(step->'rows') loop
        if replacement->>parent_col is distinct from step->>'parentId' then raise exception 'invalid collection parent'; end if;
        select string_agg(format('%I',key),',' order by key),string_agg(format('(jsonb_populate_record(null::public.%I,$1)).%I',tab,key),',' order by key)
          into cols,vals from jsonb_object_keys(replacement) key;
        execute format('insert into public.%I(%s) select %s',tab,cols,vals) using replacement;
      end loop;
    elsif action='insert' then
      if jsonb_typeof(step->'row') is distinct from 'object' then raise exception 'row required'; end if;
      select string_agg(format('%I',key),',' order by key),string_agg(format('(jsonb_populate_record(null::public.%I,$1)).%I',tab,key),',' order by key)
        into cols,vals from jsonb_object_keys(step->'row') key;
      execute format('insert into public.%I(%s) select %s',tab,cols,vals) using step->'row';
    elsif action='update' then
      if tab in ('sprint_capacity','meeting_participants') then raise exception 'use collection replacement for composite keys'; end if;
      if step->'row' ? 'id' or (step->>'expectedRevision')::integer is null then raise exception 'record identity and expected revision required'; end if;
      select string_agg(format('%I=(jsonb_populate_record(null::public.%I,$1)).%I',key,tab,key),',' order by key)
        into assignments from jsonb_object_keys(step->'row') key;
      execute format('update public.%I set %s where id=$2 and revision=$3',tab,assignments) using step->'row',(step->>'id')::uuid,(step->>'expectedRevision')::integer;
      get diagnostics affected=row_count;
      if affected<>1 then raise sqlstate 'PT409' using message='record changed or access revoked'; end if;
    elsif action='delete' then
      if tab in ('sprint_capacity','meeting_participants') then raise exception 'invalid composite delete'; end if;
      execute format('delete from public.%I where id=$1 and revision=$2',tab) using (step->>'id')::uuid,(step->>'expectedRevision')::integer;
      get diagnostics affected=row_count;
      if affected<>1 then raise sqlstate 'PT409' using message='record changed or access revoked'; end if;
    else raise exception 'invalid bundle action'; end if;
  end loop;
  return '{"ok":true}'::jsonb;
end $$;

revoke all on function public.commit_workspace_records(uuid,uuid,jsonb) from public,anon;
grant execute on function public.commit_workspace_records(uuid,uuid,jsonb) to authenticated;

create function private.sole_workspace() returns uuid language sql stable security definer set search_path='' as $$
 select case when count(*)=1 then min(workspace_id::text)::uuid end from public.workspace_members m
 where m.user_id=auth.uid() and m.status='active' and private.workspace_member(m.workspace_id)
$$;

create function private.scope_record_steps(steps jsonb,w uuid) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(case
   when s->>'action'='insert' then jsonb_set(s,'{row}',coalesce(s->'row','{}')||jsonb_build_object('workspace_id',w))
   when s->>'action'='replace_composite' then s||jsonb_build_object(
     'rows',(select coalesce(jsonb_agg(r||jsonb_build_object('workspace_id',w) order by o),'[]') from jsonb_array_elements(coalesce(s->'rows','[]')) with ordinality x(r,o)),
     'expectedRows',(select coalesce(jsonb_agg(r||jsonb_build_object('workspace_id',w) order by o),'[]') from jsonb_array_elements(coalesce(s->'expectedRows','[]')) with ordinality x(r,o)))
   else s end order by i),'[]') from jsonb_array_elements(steps) with ordinality t(s,i)
$$;

create function private.records_workspace(steps jsonb,required boolean default true) returns uuid
language plpgsql stable security invoker set search_path='' as $$
declare step jsonb; tab text; parent text; hit uuid; ws uuid[]:='{}';
begin
 if jsonb_typeof(steps) is distinct from 'array' then raise exception 'invalid record bundle'; end if;
 for step in select value from jsonb_array_elements(steps) loop
   tab:=step->>'table'; hit:=null;
   if tab not in ('tasks','subtasks','task_links','sprints','comments','activity','nudges','meetings','sprint_capacity','meeting_participants','content_tombstones') then raise exception 'invalid table'; end if;
   if step->>'action'='insert' then
     hit:=(step->'row'->>'workspace_id')::uuid;
     if hit is null and step->'row'->>'project_id' is not null then select workspace_id into hit from public.projects where id=(step->'row'->>'project_id')::uuid; end if;
     if hit is null and step->'row'->>'task_id' is not null then
       select workspace_id into hit from public.tasks where id=(step->'row'->>'task_id')::uuid;
       if hit is null then select p.workspace_id into hit from jsonb_array_elements(steps) ins join public.projects p on p.id=(ins->'row'->>'project_id')::uuid
         where ins->>'table'='tasks' and ins->>'action'='insert' and ins->'row'->>'id'=step->'row'->>'task_id' limit 1; end if;
     end if;
   elsif step->>'action' in ('update','delete') then
     execute format('select workspace_id from public.%I where id=$1',tab) into hit using (step->>'id')::uuid;
   else
     parent:=case tab when 'sprint_capacity' then 'sprints' when 'meeting_participants' then 'meetings' else 'tasks' end;
     execute format('select workspace_id from public.%I where id=$1',parent) into hit using (step->>'parentId')::uuid;
     if hit is null then select p.workspace_id into hit from jsonb_array_elements(steps) ins join public.projects p on p.id=(ins->'row'->>'project_id')::uuid
       where ins->>'table'=parent and ins->>'action'='insert' and ins->'row'->>'id'=step->>'parentId' limit 1; end if;
   end if;
   if hit is not null and not hit=any(ws) then ws:=ws||hit; end if;
 end loop;
 if cardinality(ws)>1 then raise exception 'record bundle spans workspaces'; end if;
 if cardinality(ws)=1 then return ws[1]; end if;
 if not required then return null; end if;
 hit:=private.sole_workspace();
 if hit is null then raise exception 'workspace-aware client required'; end if;
 return hit;
end $$;
revoke all on function private.sole_workspace(),private.scope_record_steps(jsonb,uuid),private.records_workspace(jsonb,boolean) from public,anon;
grant execute on function private.sole_workspace(),private.scope_record_steps(jsonb,uuid),private.records_workspace(jsonb,boolean) to authenticated;

create or replace function public.commit_record_bundle(operation_id uuid,steps jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w uuid:=private.records_workspace(steps);
begin
 return public.commit_workspace_records(operation_id,w,private.scope_record_steps(steps,w));
end $$;

create or replace function public.commit_workspace_operation(operation_id uuid, operations jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare item jsonb; result jsonb:='[]'; child uuid; w uuid; iw uuid;
begin
 if jsonb_typeof(operations) is distinct from 'array' or jsonb_array_length(operations) not between 1 and 100 then
   raise exception 'invalid workspace operation';
 end if;
 for item in select value from jsonb_array_elements(operations) loop
   if item->>'kind'='records' then iw:=coalesce((item->>'workspaceId')::uuid,private.records_workspace(item->'steps',false));
   elsif item->>'kind'='project' then
     iw:=coalesce((item->'payload'->>'workspaceId')::uuid,(select p.workspace_id from public.projects p where p.id=(item->'payload'->>'projectId')::uuid));
   else raise exception 'invalid workspace operation kind'; end if;
   if iw is not null then
     if w is null then w:=iw; elsif w<>iw then raise exception 'workspace operation spans workspaces'; end if;
   end if;
 end loop;
 w:=coalesce(w,private.sole_workspace());
 if w is null then raise exception 'workspace-aware client required'; end if;
 -- The receipt helper locks the actor, requires workspace membership and compares the exact request on retry.
 if private.begin_record_bundle(operation_id,jsonb_build_object('workspaceId',w,'workspace',operations)) then return '{"ok":true}'; end if;
 for item in select value from jsonb_array_elements(operations) loop
   child:=(item->>'operationId')::uuid;
   if child is null or child=operation_id then raise exception 'distinct child operation id required'; end if;
   if item->>'kind'='records' then
     result:=result||jsonb_build_array(public.commit_workspace_records(child,w,private.scope_record_steps(item->'steps',w)));
   else
     result:=result||jsonb_build_array(public.commit_project_transition(child,(item->'payload')||jsonb_build_object('workspaceId',w)));
   end if;
 end loop;
 return jsonb_build_object('ok',true,'results',result);
end $$;

create function public.create_workspace_invitation(w uuid, invite_email text, invite_role text default 'member') returns jsonb
language plpgsql security definer set search_path='' as $$
declare token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); inv public.invitations; r text;
begin
 perform 1 from public.workspaces where id=w for update;
 r:=private.workspace_role(w);
 if coalesce(r,'') not in ('owner','admin') or invite_role not in ('admin','member') or (invite_role='admin' and r<>'owner') then raise exception 'forbidden'; end if;
 if invite_email is null or length(invite_email)>254 or invite_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'invalid email'; end if;
 if exists(select 1 from public.profiles p where lower(p.email)=lower(btrim(invite_email)) and private.workspace_member(w,p.id)) then raise exception 'already member'; end if;
 update public.invitations set status='revoked' where workspace_id=w and email=lower(btrim(invite_email)) and kind='invite' and status='pending';
 insert into public.invitations(workspace_id,email,invited_by,workspace_role,token_hash)
 values(w,lower(btrim(invite_email)),auth.uid(),invite_role,encode(sha256(convert_to(token,'UTF8')),'hex')) returning * into inv;
 return jsonb_build_object('id',inv.id,'token',token,'email',inv.email,'expiresAt',inv.expires_at);
end $$;
create function public.list_workspace_invitations(w uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'forbidden'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'email',email,'role',workspace_role,'expires_at',expires_at,'status',status) order by created_at desc),'[]')
 from public.invitations where workspace_id=w and kind='invite' and status='pending');
end $$;
create function public.revoke_workspace_invitation(w uuid, invitation_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'forbidden'; end if;
 update public.invitations set status='revoked' where id=invitation_id and workspace_id=w and status='pending'
 and (workspace_role='member' or private.workspace_role(w)='owner');
end $$;
create function public.accept_workspace_invitation(token text) returns uuid
language plpgsql security definer set search_path='' as $$
declare inv public.invitations; email text; confirmed boolean;
begin
 if not private.is_active_account() then raise exception 'active account required'; end if;
 select lower(u.email),coalesce(to_jsonb(u)->>'email_confirmed_at','')<>'' into email,confirmed from auth.users u where id=auth.uid();
 if not coalesce(confirmed,false) then raise exception 'verified email required'; end if;
 select * into inv from public.invitations where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') and kind='invite';
 if not found then raise exception 'invalid invitation'; end if;
 perform 1 from public.workspaces where id=inv.workspace_id for update;
 select * into inv from public.invitations where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') and kind='invite' for update;
 if not found or inv.status<>'pending' or inv.expires_at<=now() or inv.email is distinct from email then raise exception 'invalid invitation'; end if;
 if coalesce(private.workspace_role_for_user(inv.workspace_id,inv.invited_by),'') not in ('owner','admin') or (inv.workspace_role='admin' and private.workspace_role_for_user(inv.workspace_id,inv.invited_by)<>'owner') then raise exception 'inviter access revoked'; end if;
 insert into public.workspace_members(workspace_id,user_id,role) values(inv.workspace_id,auth.uid(),inv.workspace_role)
 on conflict(workspace_id,user_id) do update set status='active',role=case when workspace_members.status='active' then workspace_members.role else excluded.role end;
 update public.invitations set status='accepted',accepted_at=now() where id=inv.id;
 return inv.workspace_id;
end $$;
create function private.workspace_role_for_user(w uuid,u uuid) returns text
language sql stable security definer set search_path='' as $$
 select role from public.workspace_members where workspace_id=w and user_id=u and private.workspace_member(w,u)
$$;
revoke all on function private.workspace_role_for_user(uuid,uuid) from public,anon,authenticated;

create function public.accept_legacy_workspace_invitation() returns uuid
language plpgsql security definer set search_path='' as $$
declare inv public.invitations; email text;
begin
 if not private.is_active_account() then raise exception 'active account required'; end if;
 select lower(u.email) into email from auth.users u where id=auth.uid() and coalesce(to_jsonb(u)->>'email_confirmed_at','')<>'';
 select i.* into inv from public.invitations i join public.workspaces w on w.id=i.workspace_id and w.is_default
 where i.legacy and i.email=email and i.kind='invite' and i.status='pending' and i.expires_at>now() order by i.created_at desc limit 1 for update of i;
 if not found then return null; end if;
 insert into public.workspace_members(workspace_id,user_id,role) values(inv.workspace_id,auth.uid(),case when inv.grant_admin then 'admin' else 'member' end)
 on conflict(workspace_id,user_id) do nothing;
 update public.invitations set status='accepted',accepted_at=now() where id=inv.id;
 return inv.workspace_id;
end $$;
revoke all on function public.create_workspace_invitation(uuid,text,text),public.list_workspace_invitations(uuid),public.revoke_workspace_invitation(uuid,uuid),public.accept_workspace_invitation(text),public.accept_legacy_workspace_invitation() from public,anon;
grant execute on function public.create_workspace_invitation(uuid,text,text),public.list_workspace_invitations(uuid),public.revoke_workspace_invitation(uuid,uuid),public.accept_workspace_invitation(text),public.accept_legacy_workspace_invitation() to authenticated;

create table private.project_verifiers (
 project_id uuid not null references public.projects(id) on delete cascade,
 user_id uuid not null references public.profiles(id),
 primary key(project_id,user_id)
);
insert into private.project_verifiers select project_id,user_id from public.project_members on conflict do nothing;
revoke all on private.project_verifiers from public,anon,authenticated;
create function private.retain_project_verifier() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.project_verifiers values(new.project_id,new.user_id) on conflict do nothing;
 return null;
end $$;
create trigger retain_verifier after insert on public.project_members for each row execute function private.retain_project_verifier();
revoke all on function private.retain_project_verifier() from public,anon,authenticated;
create or replace function private.public_key_visible(u uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select private.shared_workspace(u) or exists(select 1 from private.project_verifiers v
 where v.user_id=u and private.is_project_member(v.project_id))
$$;

create or replace function private.begin_record_bundle(operation_id uuid,payload jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); w uuid:=(payload->>'workspaceId')::uuid; receipt private.security_operations;
 step jsonb; r jsonb; tab text; rid uuid; pid uuid; parent uuid; projects uuid[]:='{}';
begin
 perform 1 from public.workspaces where id=w for share;
 if not private.is_active_member() or not private.workspace_member(w) then raise exception 'workspace membership required'; end if;
 perform 1 from public.profiles where id=who for update;
 select * into receipt from private.security_operations where actor=who and security_operations.operation_id=begin_record_bundle.operation_id;
 if found then
   if receipt.kind<>'records' or receipt.request is distinct from payload then raise exception 'operation id reused'; end if;
   if exists(select 1 from jsonb_array_elements_text(coalesce(receipt.result->'projectIds','[]')) p where not private.is_project_member(p::uuid)) then raise exception 'project access revoked'; end if;
   return true;
 end if;
 for step in select value from jsonb_array_elements(payload->'steps') loop
   tab:=step->>'table'; pid:=null; r:=null;
   if tab not in ('tasks','subtasks','task_links','sprints','comments','activity','nudges','meetings','sprint_capacity','meeting_participants','content_tombstones') then raise exception 'invalid table'; end if;
   if step->>'action'='insert' then r:=step->'row';
   elsif step->>'action' in ('update','delete') then
     execute format('select to_jsonb(t) from public.%I t where id=$1 and workspace_id=$2',tab) into r using (step->>'id')::uuid,w;
   else
     parent:=(step->>'parentId')::uuid;
     if tab='sprint_capacity' then select to_jsonb(t) into r from public.sprints t where id=parent and workspace_id=w;
     elsif tab='meeting_participants' then select to_jsonb(t) into r from public.meetings t where id=parent and workspace_id=w;
     else select to_jsonb(t) into r from public.tasks t where id=parent and workspace_id=w; end if;
     if r is null then select ins->'row' into r from jsonb_array_elements(payload->'steps') ins where ins->>'action'='insert' and ins->'row'->>'id'=parent::text and ins->'row'->>'workspace_id'=w::text limit 1; end if;
   end if;
   if r is null then raise exception 'record missing'; end if;
   if r->>'project_id' is not null then pid:=(r->>'project_id')::uuid;
   elsif r->>'task_id' is not null then
     select project_id into pid from public.tasks where id=(r->>'task_id')::uuid and workspace_id=w;
     if pid is null then select (ins->'row'->>'project_id')::uuid into pid from jsonb_array_elements(payload->'steps') ins where ins->>'table'='tasks' and ins->>'action'='insert' and ins->'row'->>'id'=r->>'task_id' and ins->'row'->>'workspace_id'=w::text limit 1; end if;
   end if;
   if pid is not null then
     if not private.is_project_member(pid) or not exists(select 1 from public.projects where id=pid and workspace_id=w) then raise exception 'project access denied'; end if;
     projects:=array_append(projects,pid);
   end if;
 end loop;
 insert into private.security_operations(actor,operation_id,kind,request,result) values(who,operation_id,'records',payload,jsonb_build_object('ok',true,'projectIds',projects));
 return false;
end $$;
create or replace function private.workspace_receipt(op uuid,w uuid,steps jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select private.workspace_member(w) and exists(select 1 from private.security_operations o where actor=auth.uid() and operation_id=op
 and kind='records' and request=jsonb_build_object('workspaceId',w,'steps',steps)
 and not exists(select 1 from jsonb_array_elements_text(coalesce(o.result->'projectIds','[]')) p where not private.is_project_member(p::uuid)))
$$;

create function private.mirror_profile_work() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if pg_trigger_depth()>1 then return null; end if;
 update public.workspace_members m set title=new.title,capacity=new.capacity,work_status=new.work_status
  where m.user_id=new.id and m.workspace_id=private.default_workspace();
 return null;
end $$;
create function private.mirror_member_work() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if pg_trigger_depth()>1 or new.workspace_id is distinct from private.default_workspace() then return null; end if;
 update public.profiles set title=new.title,capacity=new.capacity,work_status=new.work_status where id=new.user_id;
 return null;
end $$;
revoke all on function private.mirror_profile_work(),private.mirror_member_work() from public,anon,authenticated;
create trigger mirror_work_details after update of title,capacity,work_status on public.profiles for each row
 when ((old.title,old.capacity,old.work_status) is distinct from (new.title,new.capacity,new.work_status)) execute function private.mirror_profile_work();
create trigger mirror_work_details after update of title,capacity,work_status on public.workspace_members for each row
 when ((old.title,old.capacity,old.work_status) is distinct from (new.title,new.capacity,new.work_status)) execute function private.mirror_member_work();

do $$ declare w uuid; begin
 select id into w from public.workspaces where is_default;
 update private.security_operations set request=request||jsonb_build_object('workspaceId',w) where kind='project' and not (request ? 'workspaceId');
 update private.security_operations set request=jsonb_build_object('workspaceId',w,'steps',private.scope_record_steps(request,w))
  where kind='records' and jsonb_typeof(request)='array';
 update private.security_operations set request=request||jsonb_build_object('workspaceId',w)
  where kind='records' and jsonb_typeof(request)='object' and request ? 'workspace' and not (request ? 'workspaceId');
end $$;
