
create function private.bump_plain_project_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pid uuid := coalesce(new.project_id, old.project_id);
begin
  -- commit_plain_project sets the final revision itself and returns it to the client.
  if coalesce(current_setting('app.plain_project_commit', true), '') = 'on' then return null; end if;
  -- The creator's own membership row is written while the project is being created, before any revision was read.
  if tg_op = 'INSERT' and new.user_id = (select created_by from public.projects where id = pid) then return null; end if;
  -- Encrypted and signed projects advance their own revision through signed transitions.
  update public.projects set revision = revision + 1
  where id = pid and not encrypted and security_manifest is null;
  return null;
end $$;
revoke all on function private.bump_plain_project_revision() from public, anon, authenticated;

create trigger bump_plain_project_revision after insert or delete or update of role on public.project_members
for each row execute function private.bump_plain_project_revision();

create or replace function public.commit_plain_project(operation_id uuid, payload jsonb) returns jsonb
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
  -- Only people being added must be active, onboarded workspace members. Existing members stay as they are, so an
  -- account deactivated later cannot block saves, and a roster that omits them can still remove them.
  if exists(select 1 from unnest(member_ids) member_id
    where (creating or not exists(select 1 from public.project_members m where m.project_id = pid and m.user_id = member_id))
      and (not private.workspace_member(w, member_id)
        or not exists(select 1 from public.profiles p where p.id = member_id and p.active and p.onboarded))) then
    raise exception 'active workspace members required';
  end if;

  -- The revision written below is final; the roster trigger must not advance it again inside this transaction.
  perform set_config('app.plain_project_commit', 'on', true);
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
  -- Existing rows are updated and only missing ones inserted: the tenant trigger validates the proposed row of an
  -- INSERT ... ON CONFLICT before the conflict is resolved, which would reject an existing deactivated member.
  update public.project_members m
  set role = case when m.user_id = any(supervisor_ids) then 'supervisor' else 'developer' end
  where m.project_id = pid and m.user_id = any(member_ids)
    and m.role is distinct from case when m.user_id = any(supervisor_ids) then 'supervisor' else 'developer' end;
  insert into public.project_members(project_id, user_id, role)
  select pid, member_id, case when member_id = any(supervisor_ids) then 'supervisor' else 'developer' end
  from unnest(member_ids) member_id
  where not exists(select 1 from public.project_members m where m.project_id = pid and m.user_id = member_id);
  perform set_config('app.plain_project_commit', 'off', true);

  result := jsonb_build_object('projectId', pid, 'revision', expected_revision + 1);
  insert into private.security_operations(actor, operation_id, kind, request, result)
  values(who, operation_id, 'plain_project', request_hash, result);
  return result;
end $$;
