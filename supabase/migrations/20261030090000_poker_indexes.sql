create index if not exists poker_sessions_project_status on public.poker_sessions(project_id, status);
create index if not exists poker_sessions_created_by on public.poker_sessions(created_by);
create index if not exists poker_votes_user on private.poker_votes(user_id);
