alter table public.tasks add column if not exists rank double precision;
create index if not exists tasks_project_rank_idx on public.tasks (project_id, rank) where sprint_id is null;
