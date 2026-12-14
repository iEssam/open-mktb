create function public.commit_plain_project(operation_id uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  w uuid := (payload->>'workspaceId')::uuid;
  pid uuid := (payload->>'projectId')::uuid;
  expected_revision integer := (payload->>'expectedRevision')::integer;
  patch jsonb := payload->'patch';
  member_ids uuid[];
  supervisor_ids uuid[];
  prior public.projects;
  patched public.projects;
  receipt private.security_operations;
  request_hash jsonb;
  result jsonb;
  creating boolean;
  duplicate_members boolean;
begin
  -- Same lock order as workspace member removal and signed project transitions.
  perform 1 from public.workspaces where id = w for update;
  if not private.is_active_member() or not private.workspace_member(w) then
    raise exception 'workspace membership required' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = who for update;
  request_hash := jsonb_build_object('digest', encode(sha256(convert_to(payload::text, 'UTF8')), 'hex'));
  select * into receipt from private.security_operations o
    where o.actor = who and o.operation_id = commit_plain_project.operation_id;
  if found then
    if receipt.kind <> 'plain_project' or receipt.request is distinct from request_hash then
      raise exception 'operation id reused';
    end if;
    return receipt.result;
  end if;

  select * into prior from public.projects where id = pid for update;
  creating := not found;
  if not creating and (prior.workspace_id <> w or not private.can_manage_project(pid) or prior.encrypted) then
    raise exception 'plain project management required' using errcode = '42501';
  end if;
  if expected_revision is distinct from (case when creating then 0 else prior.revision end) then
    raise sqlstate 'PT409' using message = 'project changed';
  end if;
  if jsonb_typeof(patch) is distinct from 'object'
    or jsonb_typeof(payload->'memberIds') is distinct from 'array'
    or jsonb_typeof(payload->'supervisorIds') is distinct from 'array' then
    raise exception 'invalid project update';
  end if;
  if exists(select 1 from jsonb_object_keys(patch) k
    where k not in ('name','goal','color','mark','status','status_at','buried_at','gitlab','jira')) then
    raise exception 'invalid project patch';
  end if;

  select array_agg(distinct id), count(*) <> count(distinct id) into member_ids, duplicate_members
  from (select value::uuid as id from jsonb_array_elements_text(payload->'memberIds')) ids;
  if duplicate_members then raise exception 'invalid project members'; end if;
  select array_agg(distinct id) into supervisor_ids
  from (select value::uuid as id from jsonb_array_elements_text(payload->'supervisorIds')) ids;
  if supervisor_ids is null or member_ids is null or not supervisor_ids <@ member_ids
    or (creating and not who = any(supervisor_ids)) then
    raise exception 'project requires a supervisor who is a member';
  end if;
  if exists(select 1 from unnest(member_ids) member_id where not private.workspace_member(w, member_id)
    or not exists(select 1 from public.profiles p where p.id = member_id and p.active and p.onboarded)) then
    raise exception 'active workspace members required';
  end if;

  if creating then
    insert into public.projects(id, name, created_by, workspace_id, encrypted)
    values(pid, patch->>'name', who, w, false) returning * into prior;
  end if;
  patched := jsonb_populate_record(prior, patch);
  update public.projects set name = patched.name, goal = patched.goal, color = patched.color, mark = patched.mark,
    status = patched.status, status_at = patched.status_at, buried_at = patched.buried_at,
    gitlab = patched.gitlab, jira = patched.jira, revision = expected_revision + 1
  where id = pid and workspace_id = w and not encrypted;

  delete from public.project_members m where m.project_id = pid and not m.user_id = any(member_ids);
  insert into public.project_members(project_id, user_id, role)
  select pid, member_id, case when member_id = any(supervisor_ids) then 'supervisor' else 'developer' end
  from unnest(member_ids) member_id
  on conflict (project_id, user_id) do update set role = excluded.role
  where project_members.role is distinct from excluded.role;

  result := jsonb_build_object('projectId', pid, 'revision', expected_revision + 1);
  insert into private.security_operations(actor, operation_id, kind, request, result)
  values(who, operation_id, 'plain_project', request_hash, result);
  return result;
end $$;

revoke all on function public.commit_plain_project(uuid,jsonb) from public, anon;
grant execute on function public.commit_plain_project(uuid,jsonb) to authenticated;

with removed as (
  delete from public.project_members m using public.workspace_project_removals r, public.projects p
  where p.id = r.project_id and not p.encrypted and m.project_id = r.project_id and m.user_id = r.user_id
  returning m.project_id
)
update public.projects set revision = revision + 1 where id in (select project_id from removed);

delete from public.workspace_project_removals r using public.projects p
where p.id = r.project_id and not p.encrypted;

create or replace function public.manage_workspace_member(w uuid, target uuid, new_role text default null, remove_member boolean default false) returns void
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
     if p.encrypted then
       insert into public.workspace_project_removals(project_id,user_id) values(p.id,target) on conflict do nothing;
       delete from public.project_key_grants where project_id=p.id and recipient_user_id=target;
       update public.projects set rotation_required=true,revision=revision+1 where id=p.id;
     else
       delete from public.project_members where project_id=p.id and user_id=target;
       update public.projects set revision=revision+1 where id=p.id;
     end if;
   end loop;
 else update public.workspace_members set role=new_role where workspace_id=w and user_id=target;
 end if;
 update public.workspaces set revision=revision+1 where id=w;
end $$;
