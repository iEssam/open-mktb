\getenv pass POSTGRES_PASSWORD
alter role authenticator password :'pass';
alter role supabase_auth_admin password :'pass';
alter role supabase_storage_admin password :'pass';
create schema if not exists _realtime authorization supabase_admin;
alter schema _realtime owner to supabase_admin;
