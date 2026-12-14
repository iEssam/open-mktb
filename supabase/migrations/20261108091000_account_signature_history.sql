
create function public.my_issued_grants(p_offset integer default 0, p_limit integer default 500)
returns table(project_id uuid, key_version integer, recipient_user_id uuid, recipient_device_id text, wrapped_key text, signature text)
language sql stable security definer set search_path='' as $$
  select g.project_id, g.key_version, g.recipient_user_id, g.recipient_device_id::text, g.wrapped_key, g.signature
  from public.project_key_grants g
  where auth.uid() is not null and g.granted_by = auth.uid()
  order by g.project_id, g.key_version, g.recipient_user_id, g.recipient_device_id
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 1000)
$$;

create function public.my_signed_policies(p_offset integer default 0, p_limit integer default 500)
returns table(project_id uuid, security_manifest jsonb)
language sql stable security definer set search_path='' as $$
  select p.id, p.security_manifest
  from public.projects p
  where auth.uid() is not null
    and p.security_manifest is not null
    and jsonb_path_exists(p.security_manifest, '$.** ? (@.signer == $u)', jsonb_build_object('u', auth.uid()::text))
  order by p.id
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 1000)
$$;

revoke all on function public.my_issued_grants(integer, integer), public.my_signed_policies(integer, integer) from public, anon;
grant execute on function public.my_issued_grants(integer, integer), public.my_signed_policies(integer, integer) to authenticated;
