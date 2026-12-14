create or replace function private.can_see_meeting(mid uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case
    when exists (select 1 from public.meetings m join public.projects p on p.id=m.project_id where m.id=mid and p.encrypted)
      then exists (select 1 from public.meetings m join public.project_members pm on pm.project_id=m.project_id
                   where m.id=mid and pm.user_id=(select auth.uid()))
    else private.is_admin()
      or exists (select 1 from public.meetings m where m.id=mid and m.created_by=(select auth.uid()))
      or exists (select 1 from public.meeting_participants p where p.meeting_id=mid and p.user_id=(select auth.uid()))
  end
$$;

create function private.require_meeting_envelope() returns trigger language plpgsql security definer set search_path='' as $$
declare enc boolean; epoch integer; pending boolean; managed boolean; col text; val text;
begin
  if new.project_id is null then return new; end if;
  select encrypted,key_version,rotation_required,security_manifest is not null into enc,epoch,pending,managed from public.projects where id=new.project_id for share;
  if not coalesce(enc,false) then return new; end if;
  foreach col in array array['title','description','room','link'] loop
    val:=to_jsonb(new)->>col;
    if tg_op='UPDATE' and val is not distinct from to_jsonb(old)->>col then continue; end if;
    if pending then raise exception 'project key rotation required'; end if;
    if not private.valid_envelope(val,epoch) then raise exception 'encrypted project: meeting text must be encrypted with the current project key'; end if;
    if managed and (val !~ '^e3\.' or split_part(val,'.',3)::bigint<>new.revision) then raise exception 'authenticated content revision required'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.require_meeting_envelope() from public,anon,authenticated;
create trigger security_meeting_envelope before insert or update on public.meetings for each row execute function private.require_meeting_envelope();
