create function private.begin_record_bundle(operation_id uuid,payload jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare who uuid:=(select auth.uid()); receipt private.security_operations;
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  perform 1 from public.profiles where id=who for update;
  select * into receipt from private.security_operations where actor=who and security_operations.operation_id=begin_record_bundle.operation_id;
  if found then
    if receipt.kind<>'records' or receipt.request is distinct from payload then raise exception 'operation id reused'; end if;
    return true;
  end if;
  insert into private.security_operations(actor,operation_id,kind,request,result) values(who,operation_id,'records',payload,'{"ok":true}');
  return false;
end $$;
revoke all on function private.begin_record_bundle(uuid,jsonb) from public,anon;
grant execute on function private.begin_record_bundle(uuid,jsonb) to authenticated;

create function public.commit_record_bundle(operation_id uuid,steps jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare step jsonb; tab text; action text; cols text; vals text; assignments text; affected integer; current_ids jsonb; parent_col text; replacement jsonb;
begin
  if jsonb_typeof(steps) is distinct from 'array' or jsonb_array_length(steps)>1000 then raise exception 'invalid record bundle'; end if;
  if private.begin_record_bundle(operation_id,steps) then return '{"ok":true}'::jsonb; end if;
  for step in select value from jsonb_array_elements(steps) loop
    tab:=step->>'table';action:=step->>'action';
    if tab not in ('tasks','subtasks','task_links','sprints','comments','activity','nudges','meetings','sprint_capacity','meeting_participants','content_tombstones') then raise exception 'invalid bundle table'; end if;
    if action='assert_children' then
      if tab not in ('subtasks','task_links') then raise exception 'invalid child collection'; end if;
      -- Parent lock conflicts with new child FK checks while the collection is replaced.
      perform 1 from public.tasks where id=(step->>'parentId')::uuid for update;
      execute format('select coalesce(jsonb_agg(id::text order by id),''[]''::jsonb) from public.%I where task_id=$1',tab) into current_ids using (step->>'parentId')::uuid;
      if current_ids is distinct from step->'expectedIds' then raise sqlstate 'PT409' using message='child collection changed'; end if;
    elsif action='replace_composite' then
      if tab='sprint_capacity' then
        parent_col:='sprint_id';
        perform 1 from public.sprints where id=(step->>'parentId')::uuid for update;
      elsif tab='meeting_participants' then
        parent_col:='meeting_id';
        perform 1 from public.meetings where id=(step->>'parentId')::uuid for update;
      else raise exception 'invalid composite collection'; end if;
      execute format('select coalesce(jsonb_agg(to_jsonb(r) order by user_id),''[]''::jsonb) from public.%I r where %I=$1',tab,parent_col) into current_ids using (step->>'parentId')::uuid;
      if current_ids is distinct from step->'expectedRows' then raise sqlstate 'PT409' using message='collection changed'; end if;
      execute format('delete from public.%I where %I=$1',tab,parent_col) using (step->>'parentId')::uuid;
      get diagnostics affected=row_count;
      if affected<>jsonb_array_length(current_ids) then raise exception 'collection access revoked'; end if;
      for replacement in select value from jsonb_array_elements(step->'rows') loop
        if replacement->>parent_col is distinct from step->>'parentId' then raise exception 'invalid collection parent'; end if;
        select string_agg(format('%I',key),',' order by key),string_agg(format('(jsonb_populate_record(null::public.%I,$1)).%I',tab,key),',' order by key)
          into cols,vals from jsonb_object_keys(replacement) key;
        execute format('insert into public.%I(%s) select %s',tab,cols,vals) using replacement;
      end loop;
    elsif action='insert' then
      if jsonb_typeof(step->'row') is distinct from 'object' then raise exception 'row required'; end if;
      select string_agg(format('%I',key),',' order by key),string_agg(format('(jsonb_populate_record(null::public.%I,$1)).%I',tab,key),',' order by key)
        into cols,vals from jsonb_object_keys(step->'row') key;
      execute format('insert into public.%I(%s) select %s',tab,cols,vals) using step->'row';
    elsif action='update' then
      if tab in ('sprint_capacity','meeting_participants') then raise exception 'use collection replacement for composite keys'; end if;
      if step->'row' ? 'id' or (step->>'expectedRevision')::integer is null then raise exception 'record identity and expected revision required'; end if;
      select string_agg(format('%I=(jsonb_populate_record(null::public.%I,$1)).%I',key,tab,key),',' order by key)
        into assignments from jsonb_object_keys(step->'row') key;
      execute format('update public.%I set %s where id=$2 and revision=$3',tab,assignments) using step->'row',(step->>'id')::uuid,(step->>'expectedRevision')::integer;
      get diagnostics affected=row_count;
      if affected<>1 then raise sqlstate 'PT409' using message='record changed or access revoked'; end if;
    elsif action='delete' then
      if tab in ('sprint_capacity','meeting_participants') then raise exception 'invalid composite delete'; end if;
      execute format('delete from public.%I where id=$1 and revision=$2',tab) using (step->>'id')::uuid,(step->>'expectedRevision')::integer;
      get diagnostics affected=row_count;
      if affected<>1 then raise sqlstate 'PT409' using message='record changed or access revoked'; end if;
    else raise exception 'invalid bundle action'; end if;
  end loop;
  return '{"ok":true}'::jsonb;
end $$;
revoke all on function public.commit_record_bundle(uuid,jsonb) from public,anon;
grant execute on function public.commit_record_bundle(uuid,jsonb) to authenticated;
