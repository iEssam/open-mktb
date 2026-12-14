
create schema if not exists private;
grant usage on schema private to authenticated;


create table public.profiles (
  id uuid not null,
  email text not null,
  full_name text not null default ''::text,
  title text not null default ''::text,
  bio text not null default ''::text,
  avatar jsonb not null default '{}'::jsonb,
  cover text not null default 'blue'::text,
  work_status text not null default 'available'::text,
  capacity integer not null default 8,
  is_admin boolean not null default false,
  is_super_admin boolean not null default false,
  active boolean not null default true,
  onboarded boolean not null default false,
  last_seen_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);

create table public.invitations (
  id uuid not null default gen_random_uuid(),
  email text not null,
  kind text not null default 'invite'::text,
  status text not null default 'pending'::text,
  invited_by uuid,
  grant_admin boolean not null default false,
  projects jsonb not null default '[]'::jsonb,
  created_at timestamp with time zone not null default now(),
  expires_at timestamp with time zone not null default (now() + '24:00:00'::interval),
  accepted_at timestamp with time zone
);

create table public.projects (
  id uuid not null default gen_random_uuid(),
  name text not null,
  goal text not null default ''::text,
  color text not null default 'blue'::text,
  mark jsonb not null default '{"type": "letter"}'::jsonb,
  status text not null default 'active'::text,
  status_at timestamp with time zone not null default now(),
  buried_at timestamp with time zone,
  gitlab jsonb,
  jira jsonb,
  created_by uuid,
  created_at timestamp with time zone not null default now(),
  encrypted boolean not null default false,
  key_version integer not null default 1
);

create table public.project_members (
  project_id uuid not null,
  user_id uuid not null,
  role text not null default 'developer'::text
);

create table public.sprints (
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  number integer not null,
  start_date date not null,
  end_date date not null,
  goal text not null default ''::text,
  status text not null default 'planning'::text,
  committed_points integer not null default 0,
  scope_changes jsonb not null default '[]'::jsonb,
  closed jsonb
);

create table public.sprint_capacity (
  sprint_id uuid not null,
  user_id uuid not null,
  points integer not null
);

create table public.tasks (
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  sprint_id uuid,
  key text not null,
  title text not null,
  description text not null default ''::text,
  status text not null default 'todo'::text,
  assignee_id uuid,
  contributor_ids uuid[] not null default '{}'::uuid[],
  points integer,
  due_date date,
  mrs jsonb not null default '[]'::jsonb,
  jira jsonb,
  created_at timestamp with time zone not null default now(),
  done_at timestamp with time zone
);

create table public.subtasks (
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  title text not null,
  done boolean not null default false,
  "position" integer not null default 0
);

create table public.task_links (
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  label text not null,
  url text not null
);

create table public.comments (
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  author_id uuid,
  body text not null,
  created_at timestamp with time zone not null default now()
);

create table public.activity (
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  actor_id uuid,
  kind text not null,
  meta jsonb not null default '{}'::jsonb,
  at timestamp with time zone not null default now()
);

create table public.nudges (
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  from_id uuid not null,
  to_id uuid not null,
  message text not null,
  reply text,
  read boolean not null default false,
  at timestamp with time zone not null default now()
);

create table public.meetings (
  id uuid not null default gen_random_uuid(),
  title text not null,
  kind text not null default 'other'::text,
  start_at timestamp with time zone not null,
  end_at timestamp with time zone not null,
  mode text not null default 'room'::text,
  room text not null default ''::text,
  link text not null default ''::text,
  project_id uuid,
  description text not null default ''::text,
  created_by uuid,
  created_at timestamp with time zone not null default now()
);

create table public.meeting_participants (
  meeting_id uuid not null,
  user_id uuid not null
);

create table public.user_keys (
  user_id uuid not null,
  identity_public_key text not null,
  recovery_public_key text not null,
  created_at timestamp with time zone not null default now(),
  recovery_signature text
);

create table public.user_recovery (
  user_id uuid not null,
  wrapped_identity text not null,
  created_at timestamp with time zone not null default now()
);

create table public.user_devices (
  device_id uuid not null,
  user_id uuid not null,
  public_key text not null,
  signature text,
  wrapped_identity text,
  label text not null default ''::text,
  status text not null default 'pending'::text,
  created_at timestamp with time zone not null default now(),
  approved_at timestamp with time zone,
  revoked_at timestamp with time zone
);

create table public.project_key_grants (
  project_id uuid not null,
  key_version integer not null,
  recipient_user_id uuid not null,
  recipient_device_id text not null,
  wrapped_key text not null,
  granted_by uuid not null,
  signature text not null,
  created_at timestamp with time zone not null default now()
);


alter table public.activity add constraint activity_pkey PRIMARY KEY (id);
alter table public.comments add constraint comments_pkey PRIMARY KEY (id);
alter table public.invitations add constraint invitations_pkey PRIMARY KEY (id);
alter table public.meeting_participants add constraint meeting_participants_pkey PRIMARY KEY (meeting_id, user_id);
alter table public.meetings add constraint meetings_pkey PRIMARY KEY (id);
alter table public.nudges add constraint nudges_pkey PRIMARY KEY (id);
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);
alter table public.project_key_grants add constraint project_key_grants_pkey PRIMARY KEY (project_id, key_version, recipient_user_id, recipient_device_id);
alter table public.project_members add constraint project_members_pkey PRIMARY KEY (project_id, user_id);
alter table public.projects add constraint projects_pkey PRIMARY KEY (id);
alter table public.sprint_capacity add constraint sprint_capacity_pkey PRIMARY KEY (sprint_id, user_id);
alter table public.sprints add constraint sprints_pkey PRIMARY KEY (id);
alter table public.subtasks add constraint subtasks_pkey PRIMARY KEY (id);
alter table public.task_links add constraint task_links_pkey PRIMARY KEY (id);
alter table public.tasks add constraint tasks_pkey PRIMARY KEY (id);
alter table public.user_devices add constraint user_devices_pkey PRIMARY KEY (device_id);
alter table public.user_keys add constraint user_keys_pkey PRIMARY KEY (user_id);
alter table public.user_recovery add constraint user_recovery_pkey PRIMARY KEY (user_id);

alter table public.profiles add constraint profiles_email_key UNIQUE (email);
alter table public.sprints add constraint sprints_project_id_number_key UNIQUE (project_id, number);
alter table public.tasks add constraint tasks_project_id_key_key UNIQUE (project_id, key);

alter table public.invitations add constraint invitations_email_check CHECK ((email = lower(email)));
alter table public.invitations add constraint invitations_kind_check CHECK ((kind = ANY (ARRAY['invite'::text, 'recovery'::text])));
alter table public.invitations add constraint invitations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'revoked'::text])));
alter table public.meetings add constraint meetings_check CHECK ((end_at > start_at));
alter table public.meetings add constraint meetings_mode_check CHECK ((mode = ANY (ARRAY['room'::text, 'online'::text])));
alter table public.profiles add constraint profiles_capacity_check CHECK (((capacity >= 0) AND (capacity <= 60)));
alter table public.profiles add constraint profiles_email_check CHECK ((email = lower(email)));
alter table public.profiles add constraint profiles_work_status_check CHECK ((work_status = ANY (ARRAY['focus'::text, 'available'::text, 'meeting'::text, 'away'::text])));
alter table public.project_members add constraint project_members_role_check CHECK ((role = ANY (ARRAY['developer'::text, 'supervisor'::text])));
alter table public.projects add constraint projects_key_version_check CHECK ((key_version >= 1));
alter table public.projects add constraint projects_status_check CHECK ((status = ANY (ARRAY['active'::text, 'paused'::text, 'buried'::text])));
alter table public.sprint_capacity add constraint sprint_capacity_points_check CHECK (((points >= 0) AND (points <= 60)));
alter table public.sprints add constraint sprints_check CHECK ((end_date >= start_date));
alter table public.sprints add constraint sprints_status_check CHECK ((status = ANY (ARRAY['planning'::text, 'active'::text, 'done'::text])));
alter table public.tasks add constraint tasks_points_check CHECK ((points = ANY (ARRAY[1, 2, 3, 5, 8, 13])));
alter table public.tasks add constraint tasks_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'doing'::text, 'review'::text, 'blocked'::text, 'done'::text])));
alter table public.user_devices add constraint user_devices_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'revoked'::text])));

alter table public.activity add constraint activity_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
alter table public.activity add constraint activity_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;
alter table public.comments add constraint comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
alter table public.comments add constraint comments_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;
alter table public.invitations add constraint invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
alter table public.meeting_participants add constraint meeting_participants_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.meetings(id) ON DELETE CASCADE;
alter table public.meeting_participants add constraint meeting_participants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.meetings add constraint meetings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
alter table public.meetings add constraint meetings_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
alter table public.nudges add constraint nudges_from_id_fkey FOREIGN KEY (from_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.nudges add constraint nudges_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;
alter table public.nudges add constraint nudges_to_id_fkey FOREIGN KEY (to_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.project_key_grants add constraint project_key_grants_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.project_key_grants add constraint project_key_grants_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
alter table public.project_key_grants add constraint project_key_grants_recipient_user_id_fkey FOREIGN KEY (recipient_user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.project_members add constraint project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
alter table public.project_members add constraint project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.projects add constraint projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
alter table public.sprint_capacity add constraint sprint_capacity_sprint_id_fkey FOREIGN KEY (sprint_id) REFERENCES public.sprints(id) ON DELETE CASCADE;
alter table public.sprint_capacity add constraint sprint_capacity_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.sprints add constraint sprints_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
alter table public.subtasks add constraint subtasks_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;
alter table public.task_links add constraint task_links_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;
alter table public.tasks add constraint tasks_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
alter table public.tasks add constraint tasks_sprint_id_fkey FOREIGN KEY (sprint_id) REFERENCES public.sprints(id) ON DELETE SET NULL;
alter table public.user_devices add constraint user_devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.user_keys add constraint user_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.user_recovery add constraint user_recovery_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


CREATE INDEX activity_actor_idx ON public.activity USING btree (actor_id);
CREATE INDEX activity_task_idx ON public.activity USING btree (task_id, at DESC);
CREATE INDEX comments_author_idx ON public.comments USING btree (author_id);
CREATE INDEX comments_task_idx ON public.comments USING btree (task_id);
CREATE INDEX invitations_email_status_idx ON public.invitations USING btree (email, status);
CREATE INDEX invitations_invited_by_idx ON public.invitations USING btree (invited_by);
CREATE INDEX meeting_participants_user_idx ON public.meeting_participants USING btree (user_id);
CREATE INDEX meetings_creator_idx ON public.meetings USING btree (created_by);
CREATE INDEX meetings_project_idx ON public.meetings USING btree (project_id);
CREATE INDEX nudges_from_idx ON public.nudges USING btree (from_id);
CREATE INDEX nudges_task_idx ON public.nudges USING btree (task_id);
CREATE INDEX nudges_to_idx ON public.nudges USING btree (to_id);
CREATE INDEX project_key_grants_recipient_idx ON public.project_key_grants USING btree (recipient_user_id);
CREATE INDEX project_members_user_idx ON public.project_members USING btree (user_id);
CREATE INDEX projects_created_by_idx ON public.projects USING btree (created_by);
CREATE INDEX sprint_capacity_user_idx ON public.sprint_capacity USING btree (user_id);
CREATE INDEX subtasks_task_idx ON public.subtasks USING btree (task_id);
CREATE INDEX task_links_task_idx ON public.task_links USING btree (task_id);
CREATE INDEX tasks_assignee_idx ON public.tasks USING btree (assignee_id);
CREATE INDEX tasks_sprint_idx ON public.tasks USING btree (sprint_id);
CREATE INDEX user_devices_user_idx ON public.user_devices USING btree (user_id);


CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_admin and p.active)
$function$;

CREATE OR REPLACE FUNCTION private.is_active_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.onboarded)
$function$;

CREATE OR REPLACE FUNCTION private.is_project_member(pid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_admin() or exists (
    select 1 from public.project_members m where m.project_id = pid and m.user_id = (select auth.uid())
  )
$function$;

CREATE OR REPLACE FUNCTION private.can_manage_project(pid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_admin() or exists (
    select 1 from public.project_members m where m.project_id = pid and m.user_id = (select auth.uid()) and m.role = 'supervisor'
  )
$function$;

CREATE OR REPLACE FUNCTION private.can_see_meeting(mid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_admin()
    or exists (select 1 from public.meetings m where m.id = mid and m.created_by = (select auth.uid()))
    or exists (select 1 from public.meeting_participants p where p.meeting_id = mid and p.user_id = (select auth.uid()))
$function$;

CREATE OR REPLACE FUNCTION private.sprint_project(sid uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select project_id from public.sprints where id = sid $function$;

CREATE OR REPLACE FUNCTION private.task_project(tid uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select project_id from public.tasks where id = tid $function$;


CREATE OR REPLACE FUNCTION public.super_admin_email()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select null::text $function$;

CREATE OR REPLACE FUNCTION public.enforce_invitation_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if lower(new.email) = public.super_admin_email() then
    return new;
  end if;
  if not exists (
    select 1 from public.invitations i
    where i.email = lower(new.email) and i.kind = 'invite' and i.status = 'pending' and i.expires_at > now()
  ) then
    raise exception 'Sign-up is by invitation only';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  inv public.invitations;
  is_super boolean := lower(new.email) = public.super_admin_email();
begin
  select * into inv from public.invitations
   where email = lower(new.email) and kind = 'invite' and status = 'pending'
   order by created_at desc limit 1;

  insert into public.profiles (id, email, full_name, is_admin, is_super_admin)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data ->> 'full_name', ''), is_super or coalesce(inv.grant_admin, false), is_super);

  if inv.id is not null then
    insert into public.project_members (project_id, user_id, role)
    select (x ->> 'projectId')::uuid, new.id, coalesce(x ->> 'role', 'developer')
      from jsonb_array_elements(inv.projects) x
      where exists (select 1 from public.projects p where p.id = (x ->> 'projectId')::uuid)
    on conflict do nothing;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.close_invitation_on_onboarded()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.onboarded and not old.onboarded then
    update public.invitations set status = 'accepted', accepted_at = now()
     where email = new.email and kind = 'invite' and status = 'pending';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.setup_new_project()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.created_by is not null then
    insert into public.project_members (project_id, user_id, role) values (new.id, new.created_by, 'supervisor') on conflict do nothing;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.resolve_task_key()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  prefix text := split_part(new.key, '-', 1);
  next_n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.project_id::text, 0));
  if exists (select 1 from public.tasks t where t.project_id = new.project_id and t.key = new.key) then
    select coalesce(max(nullif(regexp_replace(t.key, '^.*-', ''), '')::int), 0) + 1 into next_n
      from public.tasks t where t.project_id = new.project_id and t.key ~ '-[0-9]+$';
    new.key := prefix || '-' || next_n;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_project_encryption()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.encrypted is distinct from old.encrypted then raise exception 'a project''s encryption cannot be changed'; end if;
  if new.key_version < old.key_version then raise exception 'key version cannot go back'; end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.enforce_envelopes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid; enc boolean;
begin
  if tg_table_name in ('tasks', 'sprints') then pid := new.project_id;
  else select t.project_id into pid from public.tasks t where t.id = new.task_id;
  end if;
  select p.encrypted into enc from public.projects p where p.id = pid;
  if not coalesce(enc, false) then return new; end if;

  if tg_table_name = 'tasks' then
    if new.title not like 'e1.%' or new.description not like 'e1.%'
       or not (new.mrs = '[]'::jsonb or jsonb_typeof(new.mrs) = 'string')
       or not (new.jira is null or jsonb_typeof(new.jira) = 'string') then
      raise exception 'encrypted project: task content must be encrypted';
    end if;
  elsif tg_table_name = 'subtasks' then
    if new.title not like 'e1.%' then raise exception 'encrypted project: subtask title must be encrypted'; end if;
  elsif tg_table_name = 'task_links' then
    if new.label not like 'e1.%' or new.url not like 'e1.%' then raise exception 'encrypted project: link must be encrypted'; end if;
  elsif tg_table_name = 'comments' then
    if new.body not like 'e1.%' then raise exception 'encrypted project: comment must be encrypted'; end if;
  elsif tg_table_name = 'nudges' then
    if new.message not like 'e1.%' or (new.reply is not null and new.reply not like 'e1.%') then raise exception 'encrypted project: nudge text must be encrypted'; end if;
  elsif tg_table_name = 'activity' then
    if new.meta ? 'reply' and (new.meta ->> 'reply') not like 'e1.%' then raise exception 'encrypted project: activity text must be encrypted'; end if;
  elsif tg_table_name = 'sprints' then
    if new.closed is not null and jsonb_typeof(new.closed) <> 'string' then raise exception 'encrypted project: closed sprint snapshot must be encrypted'; end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_device_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'active' and (
    exists (select 1 from public.user_devices d where d.user_id = new.user_id and d.status = 'active')
    or not exists (select 1 from public.user_keys k where k.user_id = new.user_id)
  ) then
    new.status := 'pending';
  end if;
  if new.status = 'revoked' then new.status := 'pending'; end if;
  new.approved_at := case when new.status = 'active' then now() else null end;
  new.revoked_at := null;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_device_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.device_id <> old.device_id or new.user_id <> old.user_id or new.public_key <> old.public_key then
    raise exception 'device identity is immutable';
  end if;
  if old.status = 'revoked' then
    raise exception 'a revoked device cannot be changed';
  end if;
  if new.status = 'active' and old.status <> 'active' then new.approved_at := now(); end if;
  if new.status = 'revoked' then new.revoked_at := now(); end if;
  return new;
end $function$;


alter table public.activity enable row level security;
alter table public.comments enable row level security;
alter table public.invitations enable row level security;
alter table public.meeting_participants enable row level security;
alter table public.meetings enable row level security;
alter table public.nudges enable row level security;
alter table public.profiles enable row level security;
alter table public.project_key_grants enable row level security;
alter table public.project_members enable row level security;
alter table public.projects enable row level security;
alter table public.sprint_capacity enable row level security;
alter table public.sprints enable row level security;
alter table public.subtasks enable row level security;
alter table public.task_links enable row level security;
alter table public.tasks enable row level security;
alter table public.user_devices enable row level security;
alter table public.user_keys enable row level security;
alter table public.user_recovery enable row level security;

create policy "activity: read" on public.activity for select to authenticated using (private.is_project_member(private.task_project(task_id)));
create policy "activity: write" on public.activity for insert to authenticated with check (((actor_id = (select auth.uid())) and private.is_project_member(private.task_project(task_id))));

create policy "comments: read" on public.comments for select to authenticated using (private.is_project_member(private.task_project(task_id)));
create policy "comments: write" on public.comments for insert to authenticated with check (((author_id = (select auth.uid())) and private.is_project_member(private.task_project(task_id))));

create policy "invitations: admins read" on public.invitations for select to authenticated using (private.is_admin());

create policy "participants: add" on public.meeting_participants for insert to authenticated with check ((exists (select 1 from public.meetings m where ((m.id = meeting_participants.meeting_id) and (m.created_by = (select auth.uid()))))));
create policy "participants: read" on public.meeting_participants for select to authenticated using (private.can_see_meeting(meeting_id));
create policy "participants: remove" on public.meeting_participants for delete to authenticated using ((exists (select 1 from public.meetings m where ((m.id = meeting_participants.meeting_id) and (m.created_by = (select auth.uid()))))));

create policy "meetings: create" on public.meetings for insert to authenticated with check ((created_by = (select auth.uid())));
create policy "meetings: delete" on public.meetings for delete to authenticated using ((created_by = (select auth.uid())));
create policy "meetings: edit" on public.meetings for update to authenticated using ((created_by = (select auth.uid()))) with check ((created_by = (select auth.uid())));
create policy "meetings: read" on public.meetings for select to authenticated using (private.can_see_meeting(id));

create policy "nudges: read" on public.nudges for select to authenticated using (((from_id = (select auth.uid())) or (to_id = (select auth.uid()))));
create policy "nudges: respond" on public.nudges for update to authenticated using ((to_id = (select auth.uid()))) with check ((to_id = (select auth.uid())));
create policy "nudges: send" on public.nudges for insert to authenticated with check (((from_id = (select auth.uid())) and private.is_project_member(private.task_project(task_id))));

create policy "profiles: edit own" on public.profiles for update to authenticated using ((id = (select auth.uid()))) with check ((id = (select auth.uid())));
create policy "profiles: team directory" on public.profiles for select to authenticated using (true);

create policy "grants: create" on public.project_key_grants for insert to authenticated with check (((granted_by = (select auth.uid())) and (exists (select 1 from public.project_members m where ((m.project_id = project_key_grants.project_id) and (m.user_id = project_key_grants.recipient_user_id)))) and (private.can_manage_project(project_id) or (recipient_user_id = (select auth.uid())))));
create policy "grants: read" on public.project_key_grants for select to authenticated using (((recipient_user_id = (select auth.uid())) or private.can_manage_project(project_id)));
create policy "grants: remove" on public.project_key_grants for delete to authenticated using (((recipient_user_id = (select auth.uid())) or private.can_manage_project(project_id)));

create policy "members: manage" on public.project_members for insert to authenticated with check (private.can_manage_project(project_id));
create policy "members: read" on public.project_members for select to authenticated using (private.is_project_member(project_id));
create policy "members: remove" on public.project_members for delete to authenticated using (private.can_manage_project(project_id));
create policy "members: update" on public.project_members for update to authenticated using (private.can_manage_project(project_id)) with check (private.can_manage_project(project_id));

create policy "projects: create" on public.projects for insert to authenticated with check (((created_by = (select auth.uid())) and (exists (select 1 from public.profiles p where ((p.id = (select auth.uid())) and p.active and p.onboarded)))));
create policy "projects: delete" on public.projects for delete to authenticated using (private.can_manage_project(id));
create policy "projects: manage" on public.projects for update to authenticated using (private.can_manage_project(id)) with check (private.can_manage_project(id));
create policy "projects: read" on public.projects for select to authenticated using (private.is_project_member(id));

create policy "capacity: clear" on public.sprint_capacity for delete to authenticated using (((user_id = (select auth.uid())) or private.can_manage_project(private.sprint_project(sprint_id))));
create policy "capacity: read" on public.sprint_capacity for select to authenticated using (private.is_project_member(private.sprint_project(sprint_id)));
create policy "capacity: update" on public.sprint_capacity for update to authenticated using (((user_id = (select auth.uid())) or private.can_manage_project(private.sprint_project(sprint_id)))) with check (((user_id = (select auth.uid())) or private.can_manage_project(private.sprint_project(sprint_id))));
create policy "capacity: write" on public.sprint_capacity for insert to authenticated with check ((private.is_project_member(private.sprint_project(sprint_id)) and ((user_id = (select auth.uid())) or private.can_manage_project(private.sprint_project(sprint_id)))));

create policy "sprints: delete" on public.sprints for delete to authenticated using (private.can_manage_project(project_id));
create policy "sprints: manage" on public.sprints for insert to authenticated with check (private.can_manage_project(project_id));
create policy "sprints: read" on public.sprints for select to authenticated using (private.is_project_member(project_id));
create policy "sprints: update" on public.sprints for update to authenticated using (private.can_manage_project(project_id)) with check (private.can_manage_project(project_id));

create policy "subtasks: all" on public.subtasks for all to authenticated using (private.is_project_member(private.task_project(task_id))) with check (private.is_project_member(private.task_project(task_id)));
create policy "links: all" on public.task_links for all to authenticated using (private.is_project_member(private.task_project(task_id))) with check (private.is_project_member(private.task_project(task_id)));

create policy "tasks: create" on public.tasks for insert to authenticated with check (private.is_project_member(project_id));
create policy "tasks: delete" on public.tasks for delete to authenticated using (private.can_manage_project(project_id));
create policy "tasks: read" on public.tasks for select to authenticated using (private.is_project_member(project_id));
create policy "tasks: update" on public.tasks for update to authenticated using (private.is_project_member(project_id)) with check (private.is_project_member(project_id));

create policy "devices: read" on public.user_devices for select to authenticated using (private.is_active_member());
create policy "devices: register own" on public.user_devices for insert to authenticated with check (((user_id = (select auth.uid())) and private.is_active_member()));
create policy "devices: remove own" on public.user_devices for delete to authenticated using ((user_id = (select auth.uid())));
create policy "devices: update own" on public.user_devices for update to authenticated using ((user_id = (select auth.uid()))) with check ((user_id = (select auth.uid())));

create policy "keys: create own" on public.user_keys for insert to authenticated with check (((user_id = (select auth.uid())) and private.is_active_member()));
create policy "keys: read" on public.user_keys for select to authenticated using (private.is_active_member());
create policy "keys: reset own" on public.user_keys for delete to authenticated using ((user_id = (select auth.uid())));

create policy "recovery: create own" on public.user_recovery for insert to authenticated with check (((user_id = (select auth.uid())) and private.is_active_member()));
create policy "recovery: read own" on public.user_recovery for select to authenticated using ((user_id = (select auth.uid())));
create policy "recovery: reset own" on public.user_recovery for delete to authenticated using ((user_id = (select auth.uid())));


revoke all on all tables in schema public from anon;
revoke all on public.invitations from authenticated;
grant select on public.invitations to authenticated;
revoke all on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (avatar, bio, capacity, cover, full_name, last_seen_at, onboarded, title, work_status) on public.profiles to authenticated;

revoke execute on function public.close_invitation_on_onboarded() from public, anon, authenticated;
revoke execute on function public.enforce_envelopes() from public, anon, authenticated;
revoke execute on function public.enforce_invitation_only() from public, anon, authenticated;
revoke execute on function public.guard_device_insert() from public, anon, authenticated;
revoke execute on function public.guard_device_update() from public, anon, authenticated;
revoke execute on function public.guard_project_encryption() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.resolve_task_key() from public, anon, authenticated;
revoke execute on function public.setup_new_project() from public, anon, authenticated;

revoke execute on function private.can_manage_project(uuid) from public, anon;
revoke execute on function private.can_see_meeting(uuid) from public, anon;
revoke execute on function private.is_admin() from public, anon;
revoke execute on function private.is_project_member(uuid) from public, anon;
revoke execute on function private.sprint_project(uuid) from public, anon;
revoke execute on function private.task_project(uuid) from public, anon;
grant execute on function private.can_manage_project(uuid) to authenticated, service_role;
grant execute on function private.can_see_meeting(uuid) to authenticated, service_role;
grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function private.is_project_member(uuid) to authenticated, service_role;
grant execute on function private.sprint_project(uuid) to authenticated, service_role;
grant execute on function private.task_project(uuid) to authenticated, service_role;


CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
CREATE TRIGGER enforce_invitation_only BEFORE INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.enforce_invitation_only();
CREATE TRIGGER profiles_onboarded AFTER UPDATE OF onboarded ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.close_invitation_on_onboarded();
CREATE TRIGGER on_project_created AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION public.setup_new_project();
CREATE TRIGGER guard_project_encryption BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.guard_project_encryption();
CREATE TRIGGER resolve_task_key BEFORE INSERT ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.resolve_task_key();
CREATE TRIGGER guard_device_insert BEFORE INSERT ON public.user_devices FOR EACH ROW EXECUTE FUNCTION public.guard_device_insert();
CREATE TRIGGER guard_device_update BEFORE UPDATE ON public.user_devices FOR EACH ROW EXECUTE FUNCTION public.guard_device_update();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.subtasks FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.task_links FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.comments FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.nudges FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.activity FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();
CREATE TRIGGER enforce_envelopes BEFORE INSERT OR UPDATE ON public.sprints FOR EACH ROW EXECUTE FUNCTION public.enforce_envelopes();


alter publication supabase_realtime add table
  public.activity, public.comments, public.meeting_participants, public.meetings, public.nudges, public.project_key_grants,
  public.project_members, public.projects, public.sprint_capacity, public.sprints, public.subtasks, public.task_links,
  public.tasks, public.user_devices, public.user_keys;
