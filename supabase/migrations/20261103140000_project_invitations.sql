create table public.project_invitations (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 inviter_id uuid not null references public.profiles(id) on delete cascade,
 invitee_id uuid not null references public.profiles(id) on delete cascade,
 status text not null default 'invited' check(status in ('invited','accepted','added','joined','declined','cancelled')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(inviter_id<>invitee_id)
);
create unique index project_invitations_open on public.project_invitations(project_id,invitee_id) where status in ('invited','accepted','added');
create index project_invitations_invitee on public.project_invitations(invitee_id,status);
alter table public.project_invitations enable row level security;
revoke all on public.project_invitations from public,anon,authenticated;
grant select on public.project_invitations to authenticated;
grant all on public.project_invitations to service_role;
create trigger a_tenant before insert or update on public.project_invitations for each row execute function private.tenant_row();
create policy tenant_boundary on public.project_invitations as restrictive for all to authenticated using (private.workspace_member(workspace_id)) with check(private.workspace_member(workspace_id));
create policy invitations_read on public.project_invitations for select to authenticated
 using (inviter_id=auth.uid() or invitee_id=auth.uid() or private.can_manage_project(project_id));

create function public.invite_to_project(p_project uuid,p_invitee uuid) returns public.project_invitations
language plpgsql security definer set search_path='' as $$
declare w uuid; enc boolean; inv public.project_invitations;
begin
 if not private.can_manage_project(p_project) then raise exception 'project manager required'; end if;
 select workspace_id,encrypted into w,enc from public.projects where id=p_project;
 if not coalesce(enc,false) then raise exception 'project is not encrypted'; end if;
 if p_invitee=auth.uid() or not private.workspace_member(w,p_invitee) then raise exception 'invitee must be another workspace member'; end if;
 if exists(select 1 from public.project_members where project_id=p_project and user_id=p_invitee) then raise exception 'already a project member'; end if;
 insert into public.project_invitations(project_id,workspace_id,inviter_id,invitee_id) values(p_project,w,auth.uid(),p_invitee) returning * into inv;
 return inv;
exception when unique_violation then raise exception 'invitation already open';
end $$;

create function public.answer_project_invitation(p_id uuid,p_accept boolean) returns public.project_invitations
language plpgsql security definer set search_path='' as $$
declare inv public.project_invitations;
begin
 update public.project_invitations set status=case when p_accept then 'accepted' else 'declined' end,updated_at=now()
 where id=p_id and invitee_id=auth.uid() and status='invited' returning * into inv;
 if not found then raise exception 'invitation not found'; end if;
 return inv;
end $$;

create function public.confirm_project_invitation_added(p_id uuid) returns public.project_invitations
language plpgsql security definer set search_path='' as $$
declare inv public.project_invitations;
begin
 select * into inv from public.project_invitations where id=p_id for update;
 if not found or not private.can_manage_project(inv.project_id) then raise exception 'project manager required'; end if;
 if inv.status<>'accepted' or not exists(select 1 from public.project_members where project_id=inv.project_id and user_id=inv.invitee_id) then raise exception 'invitation not ready'; end if;
 update public.project_invitations set status='added',updated_at=now() where id=p_id returning * into inv;
 return inv;
end $$;

create function public.confirm_project_invitation_joined(p_id uuid) returns public.project_invitations
language plpgsql security definer set search_path='' as $$
declare inv public.project_invitations;
begin
 update public.project_invitations set status='joined',updated_at=now()
 where id=p_id and invitee_id=auth.uid() and status in ('accepted','added')
 and exists(select 1 from public.project_members where project_id=project_invitations.project_id and user_id=auth.uid()) returning * into inv;
 if not found then raise exception 'invitation not found'; end if;
 return inv;
end $$;

create function public.cancel_project_invitation(p_id uuid) returns public.project_invitations
language plpgsql security definer set search_path='' as $$
declare inv public.project_invitations;
begin
 select * into inv from public.project_invitations where id=p_id for update;
 if not found or not private.can_manage_project(inv.project_id) then raise exception 'project manager required'; end if;
 if inv.status not in ('invited','accepted') then raise exception 'invitation cannot be cancelled'; end if;
 update public.project_invitations set status='cancelled',updated_at=now() where id=p_id returning * into inv;
 return inv;
end $$;
revoke all on function public.invite_to_project(uuid,uuid),public.answer_project_invitation(uuid,boolean),public.confirm_project_invitation_added(uuid),
 public.confirm_project_invitation_joined(uuid),public.cancel_project_invitation(uuid) from public,anon;
grant execute on function public.invite_to_project(uuid,uuid),public.answer_project_invitation(uuid,boolean),public.confirm_project_invitation_added(uuid),
 public.confirm_project_invitation_joined(uuid),public.cancel_project_invitation(uuid) to authenticated;
