-- The project-management check, set-based.
--
-- "grants: read", "grants: remove" (project_key_grants) and invitations_read (project_invitations) called
-- private.can_manage_project(project_id) once per row. Same rule, as an EXISTS over a security-barrier view,
-- so bulk reads hash the caller's managed projects once and single-row checks (Realtime, DELETE) probe by key.
--
-- private.managed_projects is private.visible_projects (20261210120000) narrowed to management:
--   can_manage_project(pid) = is_project_member(pid) and (workspace_admin(ws) or a 'supervisor' membership)
-- and a supervisor membership is itself a project membership, so the view is visible_projects with
-- "owner/admin or project member" tightened to "owner/admin or supervisor". Every other input (active,
-- onboarded profile; active workspace membership; not removed from the project) is the same.
--
-- Unchanged: "grants: create" and every other write policy, and the restrictive policies on both tables
-- (tenant_boundary, "security: active account", "security: grant membership"), which still apply on top.

create view private.managed_projects with (security_barrier = true, security_invoker = false) as
  select p.id
  from public.projects p
  join public.workspace_members wm on wm.workspace_id = p.workspace_id and wm.user_id = (select auth.uid()) and wm.status = 'active'
  join public.profiles pf on pf.id = wm.user_id and pf.active and pf.onboarded
  where not exists (select 1 from public.workspace_project_removals r where r.project_id = p.id and r.user_id = wm.user_id)
    and (wm.role in ('owner', 'admin')
      or exists (select 1 from public.project_members m where m.project_id = p.id and m.user_id = wm.user_id and m.role = 'supervisor'));

revoke all on private.managed_projects from public, anon;
grant select on private.managed_projects to authenticated, service_role;

alter policy "grants: read" on public.project_key_grants
  using (project_key_grants.recipient_user_id = (select auth.uid())
    or exists (select 1 from private.managed_projects m where m.id = project_key_grants.project_id));
alter policy "grants: remove" on public.project_key_grants
  using (project_key_grants.recipient_user_id = (select auth.uid())
    or exists (select 1 from private.managed_projects m where m.id = project_key_grants.project_id));
alter policy invitations_read on public.project_invitations
  using (project_invitations.inviter_id = (select auth.uid()) or project_invitations.invitee_id = (select auth.uid())
    or exists (select 1 from private.managed_projects m where m.id = project_invitations.project_id));
