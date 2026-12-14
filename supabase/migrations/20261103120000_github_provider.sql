alter table public.integration_connections drop constraint integration_connections_provider_check;
alter table public.integration_connections add constraint integration_connections_provider_check check(provider in ('gitlab','github'));
create or replace function public.configure_integration(
 p_id uuid,p_project uuid,p_provider text,p_base text,p_repository text,p_path text,p_mode text,
 p_secret text,p_version integer,p_enabled boolean,p_review boolean,p_done boolean
) returns public.integration_connections
language plpgsql security definer set search_path='' as $$
declare c public.integration_connections; w uuid;
begin
 if not private.can_manage_project(p_project) then raise exception 'project manager required'; end if;
 if p_provider not in ('gitlab','github') or p_mode not in ('signing','secret') or (p_provider='github' and p_mode<>'signing') or p_repository !~ '^[1-9][0-9]{0,15}$'
 or length(p_base)>256 or p_base !~ '^https://[^/]+$' or length(p_path)>256 or p_path !~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
 then raise exception 'invalid connection'; end if;
 if p_secret is not null and (length(p_secret)>4096 or p_secret !~ '^v1\.') then raise exception 'invalid protected secret'; end if;
 select * into c from public.integration_connections where id=p_id for update;
 if found then
  if c.project_id<>p_project or c.provider<>p_provider or c.base_url<>p_base or c.repository_id<>p_repository or c.repository_path<>p_path then raise exception 'connection identity is immutable'; end if;
  if c.credential_version is distinct from p_version then raise exception 'connection changed; reload'; end if;
  if not p_enabled or (p_mode<>c.auth_mode and p_secret is null) then delete from private.integration_credentials where connection_id=p_id; end if;
  update public.integration_connections set auth_mode=p_mode,enabled=p_enabled,auto_review=p_review,auto_done=p_done,credential_version=credential_version+1,
   last_received_at=case when p_secret is not null or not p_enabled or not c.enabled or p_mode<>c.auth_mode then null else last_received_at end,
   last_outcome=case when p_secret is not null or not p_enabled or not c.enabled or p_mode<>c.auth_mode then null else last_outcome end
  where id=p_id;
 else
  if p_version<>0 then raise exception 'connection not found'; end if;
  select workspace_id into w from public.projects where id=p_project;
  insert into public.integration_connections(id,project_id,workspace_id,provider,base_url,repository_id,repository_path,auth_mode,enabled,auto_review,auto_done)
  values(p_id,p_project,w,p_provider,p_base,p_repository,p_path,p_mode,p_enabled,p_review,p_done);
 end if;
 if p_secret is not null and p_enabled then
  insert into private.integration_credentials(connection_id,ciphertext) values(p_id,p_secret)
  on conflict(connection_id) do update set ciphertext=excluded.ciphertext;
 end if;
 update public.integration_connections set configured=exists(select 1 from private.integration_credentials where connection_id=p_id) where id=p_id returning * into c;
 return c;
end $$;
