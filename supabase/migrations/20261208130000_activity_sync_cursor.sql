-- Server-assigned cursor for incremental activity sync.
-- activity.at is supplied by the client and cannot be trusted for ordering, so
-- clients read "rows newer than the last synced_at (minus an overlap window)".
alter table public.activity add column if not exists synced_at timestamptz not null default clock_timestamp();

create or replace function private.stamp_activity_synced_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.synced_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists activity_stamp_synced_at on public.activity;
create trigger activity_stamp_synced_at before insert on public.activity
  for each row execute function private.stamp_activity_synced_at();

create index if not exists activity_workspace_synced_idx on public.activity (workspace_id, synced_at);

revoke all on function private.stamp_activity_synced_at() from public, anon, authenticated;
