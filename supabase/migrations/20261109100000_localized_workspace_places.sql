drop function public.create_workspace(text);
create function public.create_workspace(workspace_name text, default_places text[] default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  w uuid;
  names text[] := coalesce(default_places, array['القاعة الكبرى','غرفة النخيل','غرفة الواحة','غرفة السدرة']);
begin
  if not private.is_active_member() then raise exception 'active account required'; end if;
  if cardinality(names) > 50 then raise exception 'too many places'; end if;
  if exists (select 1 from unnest(names) as n(value) where length(btrim(regexp_replace(coalesce(value,''),'\s+',' ','g'))) not between 1 and 40) then
    raise exception 'invalid place name';
  end if;
  if (select count(*) from unnest(names)) <> (select count(distinct lower(btrim(regexp_replace(value,'\s+',' ','g')))) from unnest(names) as n(value)) then
    raise exception 'place already exists';
  end if;
  insert into public.workspaces(name,created_by) values(btrim(workspace_name),auth.uid()) returning id into w;
  insert into public.workspace_members(workspace_id,user_id,role) values(w,auth.uid(),'owner');
  insert into public.workspace_places(workspace_id,name,created_by)
    select w,btrim(regexp_replace(value,'\s+',' ','g')),auth.uid() from unnest(names) as n(value);
  return w;
end $$;
revoke all on function public.create_workspace(text,text[]) from public,anon;
grant execute on function public.create_workspace(text,text[]) to authenticated;
