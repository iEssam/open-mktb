-- One request that tells a client which workspace tables changed since its last refresh.
--
-- For each table the periodic refresh reads, the fingerprint is the md5 of the sorted md5s of every row the caller
-- can see in the workspace: exactly the rows of `select * from <table> where workspace_id = w` under the caller's
-- own row-level security. Any insert, update or delete the caller could see changes it; a change the caller cannot
-- see does not (security invoker, no definer rights). The client re-fetches only tables whose fingerprint moved.
-- STABLE: every table is read from the same snapshot.
create function public.sync_fingerprints(w uuid) returns jsonb
language plpgsql stable security invoker set search_path to '' as $$
declare
  t text;
  fp text;
  out jsonb := '{}';
begin
  foreach t in array array['projects', 'project_members', 'sprints', 'sprint_capacity', 'tasks', 'subtasks', 'task_links',
                           'comments', 'activity', 'nudges', 'meetings', 'meeting_participants'] loop
    execute format('select md5(coalesce(string_agg(h, %L order by h), %L)) from (select md5(x::text) h from public.%I x where x.workspace_id = $1) s', ',', '', t)
      into fp using w;
    out := out || jsonb_build_object(t, fp);
  end loop;
  return out;
end $$;
revoke all on function public.sync_fingerprints(uuid) from public, anon;
grant execute on function public.sync_fingerprints(uuid) to authenticated, service_role;
