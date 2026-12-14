create table public.workspace_places (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 name text not null check(name=btrim(name) and length(name) between 1 and 40),
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create unique index workspace_places_name on public.workspace_places(workspace_id,lower(name));
alter table public.workspace_places enable row level security;
revoke all on public.workspace_places from public,anon,authenticated;
grant select on public.workspace_places to authenticated;
grant all on public.workspace_places to service_role;
create trigger a_tenant before insert or update on public.workspace_places for each row execute function private.tenant_row();
create policy tenant_boundary on public.workspace_places as restrictive for all to authenticated using (private.workspace_member(workspace_id)) with check(private.workspace_member(workspace_id));
create policy places_read on public.workspace_places for select to authenticated using (private.workspace_member(workspace_id));

insert into public.workspace_places(workspace_id,name)
select w.id,n from public.workspaces w cross join unnest(array['القاعة الكبرى','غرفة النخيل','غرفة الواحة','غرفة السدرة']) n;

create function public.add_workspace_place(w uuid,place_name text) returns public.workspace_places
language plpgsql security definer set search_path='' as $$
declare clean text:=btrim(regexp_replace(coalesce(place_name,''),'\s+',' ','g')); p public.workspace_places;
begin
 if not private.workspace_member(w) then raise exception 'workspace member required'; end if;
 if length(clean) not between 1 and 40 then raise exception 'invalid place name'; end if;
 if (select count(*) from public.workspace_places where workspace_id=w)>=50 then raise exception 'too many places'; end if;
 insert into public.workspace_places(workspace_id,name,created_by) values(w,clean,auth.uid()) returning * into p;
 return p;
exception when unique_violation then raise exception 'place already exists';
end $$;
create function public.rename_workspace_place(w uuid,place uuid,place_name text) returns public.workspace_places
language plpgsql security definer set search_path='' as $$
declare clean text:=btrim(regexp_replace(coalesce(place_name,''),'\s+',' ','g')); p public.workspace_places;
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'workspace admin required'; end if;
 if length(clean) not between 1 and 40 then raise exception 'invalid place name'; end if;
 update public.workspace_places set name=clean where id=place and workspace_id=w returning * into p;
 if not found then raise exception 'place not found'; end if;
 return p;
exception when unique_violation then raise exception 'place already exists';
end $$;
create function public.delete_workspace_place(w uuid,place uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(private.workspace_role(w),'') not in ('owner','admin') then raise exception 'workspace admin required'; end if;
 delete from public.workspace_places where id=place and workspace_id=w;
 if not found then raise exception 'place not found'; end if;
end $$;
revoke all on function public.add_workspace_place(uuid,text),public.rename_workspace_place(uuid,uuid,text),public.delete_workspace_place(uuid,uuid) from public,anon;
grant execute on function public.add_workspace_place(uuid,text),public.rename_workspace_place(uuid,uuid,text),public.delete_workspace_place(uuid,uuid) to authenticated;
