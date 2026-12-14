
drop trigger if exists mirror_work_details on public.profiles;
drop trigger if exists mirror_work_details on public.workspace_members;
drop function if exists private.mirror_profile_work();
drop function if exists private.mirror_member_work();

create function private.neutral_profile_work() returns trigger language plpgsql set search_path='' as $$
begin
  new.title := '';
  new.capacity := 8;
  new.work_status := 'available';
  return new;
end $$;
revoke all on function private.neutral_profile_work() from public, anon, authenticated;

update public.profiles set title = '', capacity = 8, work_status = 'available'
  where title <> '' or capacity <> 8 or work_status <> 'available';

create trigger neutral_profile_work before insert or update of title, capacity, work_status on public.profiles
  for each row execute function private.neutral_profile_work();
