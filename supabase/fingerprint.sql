select k, count(*) as items, md5(string_agg(v, E'\n' order by v)) as hash from (
  select 'columns' k, c.relname||'.'||a.attname||' '||format_type(a.atttypid, a.atttypmod)||' '||a.attnotnull||' '||coalesce(pg_get_expr(d.adbin, d.adrelid), '') v
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  union all select 'constraints', conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace and contype <> 'n'
  union all select 'indexes', indexdef from pg_indexes where schemaname = 'public'
  union all select 'rls', c.relname||' '||c.relrowsecurity||' '||c.relforcerowsecurity from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  union all select 'policies', tablename||' '||policyname||' '||cmd||' '||roles::text||' '||coalesce(qual, '')||' '||coalesce(with_check, '') from pg_policies where schemaname = 'public'
  union all select 'functions', p.oid::regprocedure||' '||pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind = 'f'
  union all select 'function_acl', p.oid::regprocedure||' '||coalesce(array_to_string(p.proacl, ','), 'default') from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind = 'f'
  union all select 'triggers', c.relname||' '||t.tgname||' '||pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and (c.relnamespace = 'public'::regnamespace or (c.relnamespace = 'auth'::regnamespace and c.relname = 'users'))
  union all select 'table_acl', c.relname||' '||coalesce(array_to_string(c.relacl, ','), 'default') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  union all select 'column_acl', c.relname||'.'||a.attname||' '||array_to_string(a.attacl, ',') from pg_class c join pg_attribute a on a.attrelid = c.oid where c.relnamespace = 'public'::regnamespace and a.attacl is not null
  union all select 'realtime', schemaname||'.'||tablename from pg_publication_tables where pubname = 'supabase_realtime'
) x group by k order by k;
