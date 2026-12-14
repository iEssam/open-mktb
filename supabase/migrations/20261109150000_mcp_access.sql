
create table public.mcp_grants (
  user_id uuid not null references public.profiles(id) on delete cascade,
  client_id text not null check (length(client_id) between 1 and 200),
  access text not null default 'read' check (access in ('read', 'write')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
alter table public.mcp_grants enable row level security;
create policy mcp_grants_read on public.mcp_grants for select to authenticated using (user_id = (select auth.uid()));
create policy mcp_grants_insert on public.mcp_grants for insert to authenticated
  with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null);
create policy mcp_grants_update on public.mcp_grants for update to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null);
create policy mcp_grants_delete on public.mcp_grants for delete to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null);
revoke all on public.mcp_grants from anon;
grant select, insert, update, delete on public.mcp_grants to authenticated;

create table public.mcp_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  client_id text not null check (length(client_id) between 1 and 200),
  tool text not null check (length(tool) between 1 and 64),
  args jsonb not null default '{}'::jsonb check (pg_column_size(args) <= 4096),
  ok boolean not null,
  error text check (error is null or length(error) <= 500),
  at timestamptz not null default now()
);
create index mcp_audit_user_idx on public.mcp_audit (user_id, at desc);
alter table public.mcp_audit enable row level security;
create policy mcp_audit_read on public.mcp_audit for select to authenticated using (user_id = (select auth.uid()));
create policy mcp_audit_insert on public.mcp_audit for insert to authenticated with check (user_id = (select auth.uid()));
revoke all on public.mcp_audit from anon, authenticated;
grant select, insert on public.mcp_audit to authenticated;
