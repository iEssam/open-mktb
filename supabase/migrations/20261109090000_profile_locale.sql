alter table public.profiles add column locale text not null default 'ar' check (locale in ('ar', 'en'));
grant update (locale) on public.profiles to authenticated;
