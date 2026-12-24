-- Hosted Supabase does not let projects set custom GUCs such as app.environment, so the
-- production marker also lives in a private table. Not exposed through the API (the
-- app_private schema is not in the API's exposed schemas) and no client role has access.
create schema if not exists app_private;
revoke all on schema app_private from public;

create table if not exists app_private.instance_settings (
  key        text primary key check (char_length(key) between 1 and 100),
  value      text not null,
  updated_at timestamptz not null default now()
);
revoke all on app_private.instance_settings from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema app_private from anon, authenticated';
    execute 'revoke all on app_private.instance_settings from anon, authenticated';
  end if;
end;
$$;

comment on table app_private.instance_settings is
  'Per-database settings. key = ''environment'' with value ''production'' makes the demo seed refuse to run.';

-- True when this database is marked as production by either mechanism.
create or replace function app_private.is_production()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('app.environment', true), '') = 'production'
      or exists (select 1 from app_private.instance_settings
                 where key = 'environment' and value = 'production');
$$;
revoke all on function app_private.is_production() from public;
