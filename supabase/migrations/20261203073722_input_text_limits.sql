create or replace function private.input_text_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select
-- input-limits:begin
  '{
    "projects": {"name":{"field":"projectName","max":120},"goal":{"field":"projectDescription","max":300}},
    "sprints": {"name":{"field":"sprintName","max":60},"goal":{"field":"sprintGoal","max":500}},
    "meetings": {"title":{"field":"meetingTitle","max":120},"description":{"field":"meetingDescription","max":2000},"link":{"field":"meetingLink","max":2048}},
    "tasks": {"title":{"field":"taskTitle","max":200},"description":{"field":"taskDescription","max":10000}},
    "subtasks": {"title":{"field":"subtaskTitle","max":200}},
    "comments": {"body":{"field":"comment","max":5000}},
    "nudges": {"message":{"field":"nudgeMessage","max":120}},
    "profiles": {"full_name":{"field":"profileName","max":120},"title":{"field":"profileTitle","max":80},"bio":{"field":"profileBio","max":90}},
    "workspaces": {"name":{"field":"workspaceName","max":120}},
    "workspace_members": {"title":{"field":"profileTitle","max":80}}
  }'::jsonb
-- input-limits:end
$$;

create or replace function private.enforce_input_text_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  after_row jsonb;
  before_row jsonb := '{}'::jsonb;
  project_encrypted boolean := false;
  field_name text;
  rule jsonb;
  field_value text;
  max_units integer;
begin
  -- The existing envelope guards enforce the encrypted write path. Compare character counts only for plaintext.
  case tg_table_name
    when 'projects' then project_encrypted := new.encrypted;
    when 'sprints', 'tasks', 'meetings' then
      select p.encrypted into project_encrypted from public.projects as p where p.id = new.project_id;
    when 'subtasks', 'comments', 'nudges' then
      select p.encrypted into project_encrypted
      from public.tasks as t join public.projects as p on p.id = t.project_id
      where t.id = new.task_id;
    else null;
  end case;
  if coalesce(project_encrypted, false) then return new; end if;

  after_row := to_jsonb(new);
  if tg_op = 'UPDATE' then before_row := to_jsonb(old); end if;
  for field_name, rule in select key, value from jsonb_each(private.input_text_limits() -> tg_table_name) loop
    field_value := after_row ->> field_name;
    if field_value is null or field_value is not distinct from (before_row ->> field_name) then continue; end if;

    max_units := (rule ->> 'max')::integer;
    -- Match browser and JavaScript UTF-16 lengths. Supplementary characters use two code units.
    if char_length(field_value) + regexp_count(field_value collate "C", U&'[\+010000-\+10FFFF]') > max_units then
      raise exception using errcode = '22001', message = 'input_text_limit',
        detail = jsonb_build_object('field', rule ->> 'field', 'max', max_units)::text;
    end if;
  end loop;
  return new;
end;
$$;

revoke execute on function private.input_text_limits() from public, anon, authenticated;
revoke execute on function private.enforce_input_text_limits() from public, anon, authenticated;

do $$
declare table_name text;
  field_names text;
begin
  for table_name in select jsonb_object_keys(private.input_text_limits()) loop
    select string_agg(format('%I', field_name), ', ' order by field_name) into field_names
    from jsonb_object_keys(private.input_text_limits() -> table_name) as fields(field_name);
    execute format('drop trigger if exists validate_input_text_limits on public.%I', table_name);
    execute format(
      'create trigger validate_input_text_limits before insert or update of %s on public.%I for each row execute function private.enforce_input_text_limits()',
      field_names, table_name
    );
  end loop;
end;
$$;
