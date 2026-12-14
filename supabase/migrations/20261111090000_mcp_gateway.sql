create schema mcp;
revoke all on schema mcp from public, anon, authenticated;

create table mcp.clients (
  id text primary key,
  name text not null check (length(name) between 1 and 100),
  client_uri text check (client_uri is null or length(client_uri) <= 500),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  auth_method text not null check (auth_method in ('none','client_secret_post','client_secret_basic')),
  metadata jsonb not null,
  secret_hash bytea,
  check ((auth_method = 'none') = (secret_hash is null)),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table mcp.grants (
  user_id uuid not null references public.profiles(id) on delete cascade,
  client_id text not null references mcp.clients(id) on delete cascade,
  access text not null default 'read' check (access in ('read','write')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  primary key (user_id, client_id)
);

create table mcp.families (
  id text primary key,
  user_id uuid not null,
  client_id text not null,
  foreign key (user_id,client_id) references mcp.grants(user_id,client_id) on delete cascade
);
create table mcp.provider_records (
  model text not null,
  hash bytea not null,
  payload bytea not null,
  grant_id text references mcp.families(id) on delete cascade,
  uid_hash bytea,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  primary key(model,hash)
);
create index mcp_records_family_idx on mcp.provider_records(grant_id);
create index mcp_records_uid_idx on mcp.provider_records(model,uid_hash);
create index mcp_records_expiry_idx on mcp.provider_records(expires_at);

create table mcp.rate (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'mcp_gateway') then
    create role mcp_gateway login noinherit;
  end if;
end $$;
grant authenticated to mcp_gateway with inherit false, set true;
grant usage on schema mcp to mcp_gateway;
grant select, insert, update, delete on all tables in schema mcp to mcp_gateway;

drop policy mcp_audit_insert on public.mcp_audit;
revoke insert on public.mcp_audit from authenticated;
grant usage on schema public to mcp_gateway;
grant insert on public.mcp_audit to mcp_gateway;

drop table public.mcp_grants;

create policy mcp_audit_gateway_insert on public.mcp_audit for insert to mcp_gateway with check (true);
