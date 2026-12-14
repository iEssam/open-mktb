create table public.content_tombstones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  table_name text not null check(table_name in ('tasks','sprints','subtasks','task_links')),
  row_id uuid not null,
  revision integer not null check(revision>1),
  envelope text not null,
  actor_id uuid not null references public.profiles(id),
  unique(table_name,row_id)
);
alter table public.content_tombstones enable row level security;
revoke all on public.content_tombstones from anon,authenticated;
grant select,insert on public.content_tombstones to authenticated;
create policy "tombstones read" on public.content_tombstones for select to authenticated using(private.is_project_member(project_id));
create policy "tombstones write" on public.content_tombstones for insert to authenticated with check(actor_id=(select auth.uid()) and private.is_project_member(project_id)
  and (table_name in ('subtasks','task_links') or private.can_manage_project(project_id)));

create function private.guard_content_tombstone() returns trigger language plpgsql security definer set search_path='' as $$
declare pid uuid; current_revision integer; epoch integer;
begin
  if new.table_name in ('tasks','sprints') then
    execute format('select project_id,revision from public.%I where id=$1 for update',new.table_name) into pid,current_revision using new.row_id;
  else
    execute format('select t.project_id,r.revision from public.%I r join public.tasks t on t.id=r.task_id where r.id=$1 for update of r',new.table_name) into pid,current_revision using new.row_id;
  end if;
  if pid is distinct from new.project_id or new.revision is distinct from current_revision+1 then raise sqlstate 'PT409' using message='deleted record changed'; end if;
  select key_version into epoch from public.projects where id=pid for share;
  if not private.valid_envelope(new.envelope,epoch) or new.envelope not like 'e3.%' or split_part(new.envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated deletion required'; end if;
  return new;
end $$;
create trigger security_tombstone before insert on public.content_tombstones for each row execute function private.guard_content_tombstone();

create function private.require_tombstone_delete() returns trigger language plpgsql security definer set search_path='' as $$
declare present boolean;
begin
  execute format('select exists(select 1 from public.%I where id=$1)',new.table_name) into present using new.row_id;
  if present then raise exception 'tombstone and record deletion must commit together'; end if;
  return null;
end $$;
create constraint trigger security_tombstone_deleted after insert on public.content_tombstones deferrable initially deferred for each row execute function private.require_tombstone_delete();

create function private.require_authenticated_delete() returns trigger language plpgsql security definer set search_path='' as $$
declare pid uuid; managed boolean;
begin
  if tg_table_name in ('tasks','sprints') then pid:=old.project_id;
  else select project_id into pid from public.tasks where id=old.task_id; end if;
  -- A cascaded parent deletion has its own authenticated tombstone; project erasure is a separate access transition.
  if pid is null or not exists(select 1 from public.projects where id=pid) then return old; end if;
  select encrypted and security_manifest is not null into managed from public.projects where id=pid;
  if managed and not exists(select 1 from public.content_tombstones where table_name=tg_table_name and row_id=old.id and revision=old.revision+1) then raise exception 'authenticated deletion required'; end if;
  return old;
end $$;
do $$ declare t text; begin
  foreach t in array array['tasks','sprints','subtasks','task_links'] loop
    execute format('create trigger security_authenticated_delete before delete on public.%I for each row execute function private.require_authenticated_delete()',t);
  end loop;
end $$;
revoke all on function private.guard_content_tombstone(),private.require_tombstone_delete(),private.require_authenticated_delete() from public,anon,authenticated;
alter publication supabase_realtime add table public.content_tombstones;
