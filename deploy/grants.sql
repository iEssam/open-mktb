-- Self-hosted Data API privileges. Preserve the column-level grants from migrations.
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke delete, update on public.activity, public.comments from authenticated;
revoke delete on public.nudges from authenticated;
revoke update on public.meeting_participants, public.project_key_grants,
  public.user_keys, public.user_recovery from authenticated;
grant usage on schema public to authenticated, service_role;
grant select, insert on public.activity, public.comments, public.nudges to authenticated;
grant select, insert, delete on public.meeting_participants, public.project_key_grants,
  public.user_keys, public.user_recovery to authenticated;
grant select, insert, update, delete on public.meetings, public.project_members, public.projects,
  public.sprint_capacity, public.sprints, public.subtasks, public.task_links, public.tasks,
  public.user_devices to authenticated;
grant select on public.profiles, public.workspace_members, public.workspaces, public.invitations,
  public.projects, public.project_members, public.user_keys, public.user_devices,
  public.integration_connections, public.integration_items, public.integration_task_links,
  public.push_subscriptions, public.push_outbox to service_role;
grant update on public.profiles, public.push_outbox to service_role;
grant delete on public.push_subscriptions to service_role;
