do $$
declare
  c record;
  cname text;
  revisioned boolean;
begin
  for c in
    select col.table_name, col.column_name, col.is_nullable = 'YES' as nullable
    from information_schema.columns col
    join information_schema.tables tab on tab.table_schema = col.table_schema and tab.table_name = col.table_name and tab.table_type = 'BASE TABLE'
    where col.table_schema = 'public'
      and col.data_type in ('timestamp with time zone', 'timestamp without time zone', 'date')
    order by 1, 2
  loop
    cname := left(c.table_name || '_' || c.column_name || '_finite', 63);
    if exists (select 1 from pg_constraint where conname = cname and conrelid = format('public.%I', c.table_name)::regclass) then
      continue;
    end if;
    -- Tables with conditional writes require each update to bump the record revision. A repair is not an edit (no
    -- content changes, and timestamps are not part of signed content), so the revision trigger is paused for it alone.
    revisioned := exists (select 1 from pg_trigger where tgname = 'security_revision' and tgrelid = format('public.%I', c.table_name)::regclass);
    begin
      if revisioned then execute format('alter table public.%I disable trigger security_revision', c.table_name); end if;
      execute format('update public.%I set %I = %s where not isfinite(%I)', c.table_name, c.column_name,
        case when c.nullable then 'null' when c.column_name like '%date' then 'current_date' else 'now()' end, c.column_name);
      if revisioned then execute format('alter table public.%I enable trigger security_revision', c.table_name); end if;
    exception when others then
      raise notice 'could not repair %.%: %', c.table_name, c.column_name, sqlerrm;
    end;
    execute format('alter table public.%I add constraint %I check (%I is null or isfinite(%I)) not valid', c.table_name, cname, c.column_name, c.column_name);
    begin
      execute format('alter table public.%I validate constraint %I', c.table_name, cname);
    exception when others then
      raise notice 'left %.% not validated: %', c.table_name, c.column_name, sqlerrm;
    end;
  end loop;
end $$;
