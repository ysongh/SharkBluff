-- Shark Bluff: private application schema.
--
-- Every app table lives in 'sharkbluff'. Only the Fastify server reads or
-- writes it, through its pg pool and the server-only DATABASE_URL. Keep this
-- schema OUT of the Supabase Data API (Project Settings > Data API > Exposed
-- schemas), and revoke the Data API roles here as a second barrier, so a
-- leaked anon/publishable key can never reach custodial data. Without USAGE
-- on the schema these roles cannot reach any object inside it.
--
-- The migration runner (apps/server/src/db/migrate.ts) also creates this
-- schema up front, to hold its bookkeeping table sharkbluff.schema_migrations.

create schema if not exists sharkbluff;

revoke all on schema sharkbluff from public;

-- The Data API roles exist only on Supabase; skip them on plain Postgres.
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on schema sharkbluff from %I', api_role);
      execute format('revoke all on all tables in schema sharkbluff from %I', api_role);
      execute format('revoke all on all sequences in schema sharkbluff from %I', api_role);
      execute format('revoke all on all functions in schema sharkbluff from %I', api_role);
      execute format('alter default privileges in schema sharkbluff revoke all on tables from %I', api_role);
      execute format('alter default privileges in schema sharkbluff revoke all on sequences from %I', api_role);
      execute format('alter default privileges in schema sharkbluff revoke all on functions from %I', api_role);
    end if;
  end loop;
end
$$;
