
revoke execute on function public.super_admin_email() from public, anon, authenticated;

revoke execute on function private.is_active_member() from public, anon;
grant execute on function private.is_active_member() to authenticated, service_role;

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
    if jsonb_typeof(new.meta) <> 'object'
       or exists (select 1 from jsonb_object_keys(new.meta) k
                   where k not in ('status', 'toId', 'points', 'sprintNumber', 'iid', 'job', 'env', 'auto', 'key', 'reply')) then
      raise exception 'encrypted project: unexpected activity metadata';
    end if;
    if new.meta ? 'reply' and (new.meta ->> 'reply') not like 'e1.%' then raise exception 'encrypted project: activity text must be encrypted'; end if;
  elsif tg_table_name = 'sprints' then
    if new.closed is not null and jsonb_typeof(new.closed) <> 'string' then raise exception 'encrypted project: closed sprint snapshot must be encrypted'; end if;
  end if;
  return new;
end $function$;
