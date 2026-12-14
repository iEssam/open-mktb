create function private.forbid_deleted_reinsert() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.content_tombstones where table_name=tg_table_name and row_id=new.id) then
    raise exception 'deleted record cannot be restored';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['tasks','sprints','subtasks','task_links'] loop
    execute format('create trigger security_no_deleted_reinsert before insert on public.%I for each row execute function private.forbid_deleted_reinsert()',t);
  end loop;
end $$;
revoke all on function private.forbid_deleted_reinsert() from public,anon,authenticated;
