-- Shark Bluff Phase 4: ENS record writes on Sepolia (PRP §7, §10 ens_jobs).
-- Joins and round ends queue records here; a worker sends one resolver
-- multicall per name. Each transaction is signed first and its hash stored
-- before it is broadcast (status 'sent'), so an uncertain send is recovered
-- from its receipt. Joining never waits for ENS.

create table sharkbluff.ens_jobs (
  id           bigint generated always as identity primary key,
  name         text not null,
  player_id    bigint references sharkbluff.players (id),
  records_json jsonb not null,
  status       text not null default 'pending' check (status in ('pending', 'sent', 'confirmed', 'failed')),
  tx_hash      text,
  raw_tx       text,
  attempts     integer not null default 0,
  error        text,
  created_ms   bigint not null,
  updated_ms   bigint not null
);
-- One pending batch per name: later updates merge into it (one multicall per name).
create unique index ens_jobs_one_pending_key on sharkbluff.ens_jobs (name) where status = 'pending';
create index ens_jobs_open_idx on sharkbluff.ens_jobs (created_ms) where status in ('pending', 'sent');
create index ens_jobs_player_id_idx on sharkbluff.ens_jobs (player_id);
comment on column sharkbluff.ens_jobs.records_json is 'ENSIP-5 text records to set: {key: value}, all strings.';
comment on column sharkbluff.ens_jobs.raw_tx is 'The signed transaction (public once broadcast), kept to rebroadcast the same bytes.';

-- Second barrier for the new table (see the first migration).
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on all tables in schema sharkbluff from %I', api_role);
      execute format('revoke all on all sequences in schema sharkbluff from %I', api_role);
    end if;
  end loop;
end
$$;
