create or replace function private.valid_envelope(value text,epoch integer) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(value ~ ('^(e[12]\.' || epoch::text || '|e3\.' || epoch::text || '\.[1-9][0-9]*)\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'),false)
$$;
do $$ declare t text; begin
  foreach t in array array['comments','activity','task_links'] loop
    execute format('alter table public.%I add column revision integer not null default 1 check(revision>0)',t);
    execute format('create trigger security_revision before update on public.%I for each row execute function private.require_revision()',t);
  end loop;
end $$;

create function private.require_content_revision() returns trigger language plpgsql security definer set search_path='' as $$
declare pid uuid; managed boolean; fields text[]; col text; val jsonb; n jsonb:=to_jsonb(new); o jsonb:='{}'; envelope text;
begin
  if tg_op='UPDATE' then o:=to_jsonb(old); end if;
  if tg_table_name in ('tasks','sprints') then pid:=new.project_id; else select project_id into pid from public.tasks where id=new.task_id; end if;
  select encrypted and security_manifest is not null into managed from public.projects where id=pid;
  if not coalesce(managed,false) then return new; end if;
  fields:=case tg_table_name when 'tasks' then array['title','description','mrs','jira'] when 'subtasks' then array['title']
    when 'task_links' then array['label','url'] when 'comments' then array['body'] when 'nudges' then array['message','reply']
    when 'sprints' then array['closed'] else array[]::text[] end;
  foreach col in array fields loop
    val:=n->col;
    if tg_op='UPDATE' and val is not distinct from o->col then continue; end if;
    envelope:=n->>col;
    if coalesce(envelope,'') !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or split_part(envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated content revision required'; end if;
  end loop;
  if tg_table_name='activity' and n->'meta' ? 'reply' then
    envelope:=n->'meta'->>'reply';
    if coalesce(envelope,'') !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or split_part(envelope,'.',3)::bigint<>new.revision then raise exception 'authenticated reply revision required'; end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['tasks','sprints','subtasks','task_links','comments','nudges','activity'] loop
    execute format('create trigger security_content_revision before insert or update on public.%I for each row execute function private.require_content_revision()',t);
  end loop;
end $$;
revoke all on function private.require_content_revision() from public,anon,authenticated;
