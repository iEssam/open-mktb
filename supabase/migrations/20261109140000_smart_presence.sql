alter table public.workspace_members
  add column work_schedule jsonb check (work_schedule is null or (jsonb_typeof(work_schedule) = 'object' and pg_column_size(work_schedule) <= 2048)),
  add column status_override text check (status_override in ('focus', 'available', 'meeting', 'away')),
  add column status_override_until timestamptz check (status_override_until is null or status_override is not null);

grant update (work_schedule, status_override, status_override_until) on public.workspace_members to authenticated;
