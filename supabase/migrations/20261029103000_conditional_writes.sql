create function private.require_revision() returns trigger language plpgsql set search_path='' as $$
begin
  if new.revision <> old.revision+1 then raise exception 'stale or missing record revision' using errcode='PT409'; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['tasks','sprints','subtasks','nudges','meetings'] loop
    execute format('alter table public.%I add column revision integer not null default 1 check(revision>0)',t);
    execute format('create trigger security_revision before update on public.%I for each row execute function private.require_revision()',t);
  end loop;
end $$;
grant update(revision) on public.nudges to authenticated;
revoke all on function private.require_revision() from public,anon,authenticated;
