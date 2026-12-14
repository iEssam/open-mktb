create function private.track_signed_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare issuer uuid;
begin
  if tg_table_name='projects' then
    if new.security_manifest is null then return new; end if;
    if tg_op='UPDATE' and new.security_manifest is not distinct from old.security_manifest then return new; end if;
    issuer:=(new.security_manifest->>'signer')::uuid;
    update public.user_keys set operation_revision=operation_revision+1 where user_id=issuer;
  else
    if tg_op<>'INSERT' then
      update public.user_keys set operation_revision=operation_revision+1 where user_id=old.granted_by;
    end if;
    if tg_op<>'DELETE' then
      update public.user_keys set operation_revision=operation_revision+1 where user_id=new.granted_by;
    end if;
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function private.track_signed_history() from public,anon,authenticated;
create trigger security_history_grants after insert or update or delete on public.project_key_grants
  for each row execute function private.track_signed_history();
create trigger security_history_policies after insert or update on public.projects
  for each row execute function private.track_signed_history();
