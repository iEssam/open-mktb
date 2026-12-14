create or replace function private.require_goal_envelope() returns trigger language plpgsql security definer set search_path='' as $$
declare col text; val text;
begin
  if not (new.encrypted and new.security_manifest is not null) then return new; end if;
  foreach col in array array['name','goal'] loop
    val:=to_jsonb(new)->>col;
    if tg_op='UPDATE' and val is not distinct from to_jsonb(old)->>col then continue; end if;
    if tg_op='INSERT' and val='' then continue; end if;
    if val !~ '^e3\.[1-9][0-9]*\.[1-9][0-9]*\.' or not private.valid_envelope(val,new.key_version)
      or (tg_op='UPDATE' and split_part(val,'.',3)::bigint<>new.revision) then
      raise exception 'encrypted project: % must be encrypted with the current project key',col;
    end if;
  end loop;
  return new;
end $$;
