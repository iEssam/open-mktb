alter table public.projects add column security_manifest jsonb;
create function private.guard_project_manifest() returns trigger
language plpgsql set search_path='' as $$
declare m jsonb:=new.security_manifest;
begin
  if tg_op='UPDATE' and old.security_manifest is not null and m is null then raise exception 'cannot remove a signed policy'; end if;
  if m is not null then
    if jsonb_typeof(m)<>'object' or m->>'projectId' is distinct from new.id::text
      or (m->>'encrypted')::boolean is distinct from new.encrypted
      or (m->>'keyVersion')::integer is distinct from new.key_version
      or m->>'schema' is distinct from '1' or not (m ? 'signature') then
      raise exception 'policy does not match project';
    end if;
    if tg_op='UPDATE' and old.security_manifest is not null and m is distinct from old.security_manifest then
      if (m->>'revision')::integer <> (old.security_manifest->>'revision')::integer+1
        or m->'previous'->>'signature' is distinct from old.security_manifest->>'signature' then
        raise exception 'stale project policy';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger security_manifest before insert or update on public.projects for each row execute function private.guard_project_manifest();
revoke all on function private.guard_project_manifest() from public,anon,authenticated;
