-- The service can reserve exactly one invited account, only on an empty instance.
-- A consumed reservation remains consumed even if an account is later removed.
create table private.first_administrator (
  singleton boolean primary key default true check (singleton),
  email text not null,
  account_id uuid not null default gen_random_uuid(),
  claimed boolean not null default false
);
revoke all on private.first_administrator from public, anon, authenticated, service_role;
alter table private.first_administrator enable row level security;

create function public.prepare_first_administrator(operator_email text) returns uuid
language plpgsql security definer set search_path='' as $$
declare target text := lower(btrim(operator_email));
begin
  if target is null or length(target)>254 or target !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'invalid operator email';
  end if;
  if exists(select 1 from auth.users) or exists(select 1 from public.profiles)
     or exists(select 1 from public.workspace_members) then
    raise exception 'installation already initialized';
  end if;
  insert into private.first_administrator(email) values(target) on conflict do nothing;
  if not exists(select 1 from private.first_administrator where email=target and not claimed) then
    raise exception 'administrator already reserved';
  end if;
  return (select account_id from private.first_administrator where email=target);
end $$;
revoke all on function public.prepare_first_administrator(text) from public, anon, authenticated;
grant execute on function public.prepare_first_administrator(text) to service_role;

create or replace function public.enforce_invitation_only() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from private.first_administrator
            where email=lower(new.email) and not claimed for update) then
    if not exists(select 1 from private.first_administrator where account_id=new.id)
       or exists(select 1 from public.profiles) then
      raise exception 'administrator invitation required';
    end if;
    return new;
  end if;
  if not exists(select 1 from public.invitations i where i.email=lower(new.email)
                and i.kind='invite' and i.status='pending' and i.expires_at>now()) then
    raise exception 'Sign-up is by invitation only';
  end if;
  return new;
end $$;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
declare inv public.invitations; is_super boolean:=false;
begin
 update private.first_administrator set claimed=true
   where email=lower(new.email) and account_id=new.id and not claimed
     and not exists(select 1 from public.profiles);
 is_super:=found;
 select * into inv from public.invitations where email=lower(new.email) and kind='invite' and status='pending' and token_hash is null
  order by created_at desc limit 1;
 insert into public.profiles(id,email,full_name,is_admin,is_super_admin)
  values(new.id,lower(new.email),coalesce(new.raw_user_meta_data->>'full_name',''),is_super,is_super);
 -- A fresh installation: the platform super administrator takes ownership of the default workspace when it
 -- has no active owner (never displacing one), so the first organization is administrable.
 if is_super and not exists(select 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
   where w.is_default and m.role='owner' and m.status='active') then
   insert into public.workspace_members(workspace_id,user_id,role) select id,new.id,'owner' from public.workspaces where is_default
    on conflict(workspace_id,user_id) do update set role='owner',status='active';
   update public.workspaces set created_by=coalesce(created_by,new.id) where is_default;
 end if;
 if inv.id is not null then
   insert into public.workspace_members(workspace_id,user_id,role) values(inv.workspace_id,new.id,case when inv.grant_admin then 'admin' else 'member' end)
    on conflict(workspace_id,user_id) do nothing;
   insert into public.project_members(project_id,user_id,role)
    select (x->>'projectId')::uuid,new.id,coalesce(x->>'role','developer') from jsonb_array_elements(inv.projects) x
    where exists(select 1 from public.projects p where p.id=(x->>'projectId')::uuid and p.security_manifest is null and p.workspace_id=inv.workspace_id)
   on conflict do nothing;
 end if;
 return new;
end $$;

drop function public.super_admin_email();

create or replace function public.accept_legacy_workspace_invitation() returns uuid
language plpgsql security definer set search_path='' as $$
declare inv public.invitations; verified_email text;
begin
 if not private.is_active_account() then raise exception 'active account required'; end if;
 select lower(u.email) into verified_email from auth.users u where id=auth.uid() and coalesce(to_jsonb(u)->>'email_confirmed_at','')<>'';
 select i.* into inv from public.invitations i join public.workspaces w on w.id=i.workspace_id and w.is_default
 where i.legacy and i.email=verified_email and i.kind='invite' and i.status='pending' and i.expires_at>now() order by i.created_at desc limit 1 for update of i;
 if not found then return null; end if;
 insert into public.workspace_members(workspace_id,user_id,role) values(inv.workspace_id,auth.uid(),case when inv.grant_admin then 'admin' else 'member' end)
 on conflict(workspace_id,user_id) do nothing;
 update public.invitations set status='accepted',accepted_at=now() where id=inv.id;
 return inv.workspace_id;
end $$;
