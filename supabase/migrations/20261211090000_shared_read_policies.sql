-- Same access rules, cheaper to evaluate.
--
-- The shared policies called a SECURITY DEFINER helper once per row:
--   * "security: active account" ran private.is_active_account() per row although it takes no argument;
--   * tenant_boundary ran private.workspace_member(workspace_id) per row;
--   * project read policies ran private.is_project_member(...) per row.
-- Now the no-argument check runs once per statement (an InitPlan), and the per-row checks become an
-- EXISTS over a security-barrier view. As with the activity policy, the planner then hashes the
-- caller's workspaces/projects once for bulk reads and probes per row for Realtime's single-row check.
--
-- private.my_workspaces is exactly private.workspace_member(w) for the caller: an active membership
-- whose profile is active. private.visible_projects (20261210120000) is exactly private.is_project_member().

create view private.my_workspaces with (security_barrier = true, security_invoker = false) as
  select m.workspace_id as id
  from public.workspace_members m
  join public.profiles p on p.id = m.user_id and p.active
  where m.user_id = (select auth.uid()) and m.status = 'active';

revoke all on private.my_workspaces from public, anon;
grant select on private.my_workspaces to authenticated, service_role;

-- 1. "security: active account": once per statement.
do $$
declare t text;
begin
  foreach t in array array['activity','comments','invitations','meeting_participants','meetings','nudges','profiles',
    'project_key_grants','project_members','projects','sprint_capacity','sprints','subtasks','task_links','tasks',
    'user_devices','user_keys','user_recovery'] loop
    execute format('alter policy "security: active account" on public.%I using ((select private.is_active_account())) with check ((select private.is_active_account()))', t);
  end loop;
end $$;

-- 2. tenant_boundary: the caller's workspaces.
do $$
declare t text;
begin
  foreach t in array array['activity','comments','content_tombstones','integration_automation_marks','integration_connections',
    'integration_deliveries','integration_items','integration_task_links','invitations','meeting_participants','meetings',
    'nudges','poker_sessions','project_git_automation','project_invitations','project_key_grants','project_members',
    'projects','sprint_capacity','sprints','subtasks','task_links','tasks','workspace_places'] loop
    execute format('alter policy tenant_boundary on public.%1$I '
      'using (exists (select 1 from private.my_workspaces w where w.id = %1$I.workspace_id)) '
      'with check (exists (select 1 from private.my_workspaces w where w.id = %1$I.workspace_id))', t);
  end loop;
end $$;

alter policy places_read on public.workspace_places
  using (exists (select 1 from private.my_workspaces w where w.id = workspace_places.workspace_id));
alter policy workspace_read on public.workspaces
  using (exists (select 1 from private.my_workspaces w where w.id = workspaces.id));
alter policy members_read on public.workspace_members
  using (workspace_members.user_id = (select auth.uid())
    or exists (select 1 from private.my_workspaces w where w.id = workspace_members.workspace_id));
alter policy member_details on public.workspace_members
  using (workspace_members.user_id = (select auth.uid()) and private.workspace_member(workspace_members.workspace_id))
  with check (workspace_members.user_id = (select auth.uid()) and private.workspace_member(workspace_members.workspace_id));

-- 3. Project read policies: the caller's visible projects.
alter policy "tasks: read" on public.tasks
  using (exists (select 1 from private.visible_projects v where v.id = tasks.project_id));
alter policy "projects: read" on public.projects
  using (exists (select 1 from private.visible_projects v where v.id = projects.id));
alter policy "sprints: read" on public.sprints
  using (exists (select 1 from private.visible_projects v where v.id = sprints.project_id));
alter policy "members: read" on public.project_members
  using (exists (select 1 from private.visible_projects v where v.id = project_members.project_id));
alter policy "tombstones read" on public.content_tombstones
  using (exists (select 1 from private.visible_projects v where v.id = content_tombstones.project_id));
alter policy "poker: members read" on public.poker_sessions
  using (exists (select 1 from private.visible_projects v where v.id = poker_sessions.project_id));
alter policy integration_read on public.integration_connections
  using (exists (select 1 from private.visible_projects v where v.id = integration_connections.project_id));
alter policy integration_read on public.integration_items
  using (exists (select 1 from private.visible_projects v where v.id = integration_items.project_id));
alter policy integration_read on public.integration_task_links
  using (exists (select 1 from private.visible_projects v where v.id = integration_task_links.project_id));
alter policy removals_read on public.workspace_project_removals
  using (exists (select 1 from private.visible_projects v where v.id = workspace_project_removals.project_id));
alter policy "comments: read" on public.comments
  using (exists (select 1 from private.visible_projects v where v.id = private.task_project(comments.task_id)));
alter policy "capacity: read" on public.sprint_capacity
  using (exists (select 1 from private.visible_projects v where v.id = private.sprint_project(sprint_capacity.sprint_id)));
alter policy "subtasks: all" on public.subtasks
  using (exists (select 1 from private.visible_projects v where v.id = private.task_project(subtasks.task_id)))
  with check (exists (select 1 from private.visible_projects v where v.id = private.task_project(subtasks.task_id)));
alter policy "links: all" on public.task_links
  using (exists (select 1 from private.visible_projects v where v.id = private.task_project(task_links.task_id)))
  with check (exists (select 1 from private.visible_projects v where v.id = private.task_project(task_links.task_id)));
alter policy "security: nudge membership" on public.nudges
  using (exists (select 1 from private.visible_projects v where v.id = private.task_project(nudges.task_id)))
  with check (exists (select 1 from private.visible_projects v where v.id = private.task_project(nudges.task_id)));
alter policy "security: capacity membership" on public.sprint_capacity
  using (exists (select 1 from private.visible_projects v where v.id = private.sprint_project(sprint_capacity.sprint_id)))
  with check (exists (select 1 from private.visible_projects v where v.id = private.sprint_project(sprint_capacity.sprint_id)));
alter policy "security: grant membership" on public.project_key_grants
  using (exists (select 1 from private.visible_projects v where v.id = project_key_grants.project_id))
  with check (exists (select 1 from private.visible_projects v where v.id = project_key_grants.project_id));

-- 4. auth.uid() once per statement (Performance Advisor: auth_rls_initplan).
alter policy invitations_read on public.project_invitations
  using (project_invitations.inviter_id = (select auth.uid()) or project_invitations.invitee_id = (select auth.uid())
    or private.can_manage_project(project_invitations.project_id));
alter policy deletions_read on public.workspace_deletions
  using (exists (select 1 from private.my_workspaces w where w.id = workspace_deletions.workspace_id)
    and (workspace_deletions.project_id is null
      or exists (select 1 from private.visible_projects v where v.id = workspace_deletions.project_id)
      or (workspace_deletions.table_name = 'project_members' and (workspace_deletions.old_key ->> 'user_id') = (select auth.uid())::text)));
alter policy "own push devices" on public.push_subscriptions
  using (push_subscriptions.user_id = (select auth.uid()) and (select private.is_active_account()))
  with check (push_subscriptions.user_id = (select auth.uid()) and (select private.is_active_account()));
