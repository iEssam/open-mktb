create function public.commit_workspace_operation(operation_id uuid, operations jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare item jsonb; result jsonb := '[]'; child uuid;
begin
  if jsonb_typeof(operations) is distinct from 'array' or jsonb_array_length(operations) not between 1 and 100 then
    raise exception 'invalid workspace operation';
  end if;
  -- The receipt helper locks the actor and compares the exact request on retry.
  if private.begin_record_bundle(operation_id,jsonb_build_object('workspace',operations)) then return '{"ok":true}'; end if;
  for item in select value from jsonb_array_elements(operations) loop
    child := (item->>'operationId')::uuid;
    if child is null or child=operation_id then raise exception 'distinct child operation id required'; end if;
    if item->>'kind'='records' then
      result := result || jsonb_build_array(public.commit_record_bundle(child,item->'steps'));
    elsif item->>'kind'='project' then
      result := result || jsonb_build_array(public.commit_project_transition(child,item->'payload'));
    else raise exception 'invalid workspace operation kind'; end if;
  end loop;
  return jsonb_build_object('ok',true,'results',result);
end $$;
revoke all on function public.commit_workspace_operation(uuid,jsonb) from public,anon;
grant execute on function public.commit_workspace_operation(uuid,jsonb) to authenticated;
