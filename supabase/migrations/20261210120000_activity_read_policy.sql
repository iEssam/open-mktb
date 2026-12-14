-- Activity read access, evaluated so PostgreSQL can pick the right plan for each access pattern.
--
-- The policy called private.is_project_member(private.task_project(task_id)) for every row: about seven nested
-- SECURITY DEFINER calls per row, ~535 ms to read one workspace's ~490 activity rows on production.
--
-- It is now a correlated EXISTS over a view of the caller's visible projects. The planner turns that into an
-- AlternativeSubPlan and chooses per query: a hashed set built once for bulk reads, and a per-row primary-key
-- probe for single-row checks such as Realtime's walrus statement. Measured on production in a rolled-back
-- transaction: bulk 535 -> 28 ms, single row 1.77 -> 0.58 ms, Realtime check 1.9 -> 0.8 ms, with identical
-- visibility for every member. (A set-returning-function version was faster for bulk but made each Realtime
-- check grow with the number of projects, up to ~30x slower at 100 projects, so it was not used.)
--
-- Same rule as private.is_project_member(): an active, onboarded profile; an active membership of the project's
-- workspace; not removed from the project; and workspace owner/admin or project member. The view runs with its
-- owner's rights (like the SECURITY DEFINER helpers) and is a security barrier, so no caller-supplied predicate
-- is evaluated before its own filters.
create view private.visible_projects with (security_barrier = true, security_invoker = false) as
  select p.id
  from public.projects p
  join public.workspace_members wm on wm.workspace_id = p.workspace_id and wm.user_id = (select auth.uid()) and wm.status = 'active'
  join public.profiles pf on pf.id = wm.user_id and pf.active and pf.onboarded
  where not exists (select 1 from public.workspace_project_removals r where r.project_id = p.id and r.user_id = wm.user_id)
    and (wm.role in ('owner', 'admin') or exists (select 1 from public.project_members m where m.project_id = p.id and m.user_id = wm.user_id));
revoke all on private.visible_projects from public, anon;
grant select on private.visible_projects to authenticated, service_role;

drop policy "activity: read" on public.activity;
create policy "activity: read" on public.activity for select to authenticated
  using (exists (select 1 from private.visible_projects v where v.id = private.task_project(task_id)));
