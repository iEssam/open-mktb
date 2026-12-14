
alter table public.project_invitations add column content_checkpoint jsonb
  check (content_checkpoint is null or (jsonb_typeof(content_checkpoint) = 'object' and octet_length(content_checkpoint::text) <= 16777216));

create function public.set_invitation_checkpoint(p_id uuid, p_checkpoint jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.project_invitations set content_checkpoint = p_checkpoint, updated_at = now()
   where id = p_id and inviter_id = auth.uid() and status in ('invited', 'accepted');
  if not found then raise exception 'only the inviter of an open invitation can attach its checkpoint'; end if;
end $$;
revoke all on function public.set_invitation_checkpoint(uuid, jsonb) from public, anon;
grant execute on function public.set_invitation_checkpoint(uuid, jsonb) to authenticated;
