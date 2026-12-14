CREATE OR REPLACE FUNCTION public.resolve_task_key()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  prefix text := coalesce(nullif(split_part(new.key, '-', 1), ''), 'TSK');
  next_n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.project_id::text, 0));
  if new.key is null or new.key = '' or exists (select 1 from public.tasks t where t.project_id = new.project_id and t.key = new.key) then
    select coalesce(max(nullif(regexp_replace(t.key, '^.*-', ''), '')::int), 0) + 1 into next_n
      from public.tasks t where t.project_id = new.project_id and t.key ~ '-[0-9]+$';
    new.key := prefix || '-' || next_n;
  end if;
  return new;
end $function$;
