-- Shark Bluff Phase 2: the Shark (plans, offers, per-round PnL), surprise
-- snapshots, crashes and the HCS message log (PRP §4.6, §4.7, §5, §6, §10).
-- Token units, tinybars, prices (tinybars per DIAM) and *_ms are BIGINT.

-- Snapshot progress. rounds.snapshot_reveal_json (Phase 1 column) holds the
-- secret {roundId, times, salt} until it is revealed on HCS at round end.
alter table sharkbluff.rounds
  add column snapshots_fired      integer not null default 0,
  add column snapshot_revealed_ms bigint;

-- Every message the server posted to the deployment topic.
create table sharkbluff.hcs (
  id           bigint generated always as identity primary key,
  round_id     bigint references sharkbluff.rounds (id),
  seq          bigint,
  type         text not null,
  json         jsonb not null,
  consensus_ts text,
  tx_id        text not null unique,
  created_ms   bigint not null
);
create index hcs_round_id_idx on sharkbluff.hcs (round_id);
comment on column sharkbluff.hcs.seq is 'Topic sequence number from the receipt.';

create table sharkbluff.crashes (
  id           bigint generated always as identity primary key,
  round_id     bigint not null references sharkbluff.rounds (id),
  start_ms     bigint not null,
  closes_at_ms bigint not null,
  end_ms       bigint,
  drop_pct     numeric(6, 2) not null,
  peak_price   bigint not null,
  start_price  bigint not null,
  holders_json jsonb not null,
  survivors    integer
);
-- PRP §4.7: one crash open at a time.
create unique index crashes_one_open_key on sharkbluff.crashes ((true)) where end_ms is null;
create index crashes_round_id_idx on sharkbluff.crashes (round_id);
comment on column sharkbluff.crashes.holders_json is 'Players holding >= MIN_HOLD at crash start: [{playerId, units}].';

create table sharkbluff.shark_plans (
  id           bigint generated always as identity primary key,
  round_id     bigint not null references sharkbluff.rounds (id),
  commit_hash  text not null,
  reveal_json  jsonb not null,
  created_ms   bigint not null,
  reveal_at_ms bigint not null,
  revealed_ms  bigint,
  commit_tx_id text,
  reveal_tx_id text
);
create index shark_plans_round_id_idx on sharkbluff.shark_plans (round_id);
create index shark_plans_unrevealed_idx on sharkbluff.shark_plans (reveal_at_ms) where revealed_ms is null;
comment on column sharkbluff.shark_plans.reveal_json is 'Secret until revealed_ms: never served before the reveal.';

create table sharkbluff.offers (
  id         bigint generated always as identity primary key,
  round_id   bigint not null references sharkbluff.rounds (id),
  player_id  bigint not null references sharkbluff.players (id),
  plan_id    bigint references sharkbluff.shark_plans (id),
  tokens     bigint not null check (tokens > 0),
  price      bigint not null check (price > 0),
  expires_ms bigint not null,
  status     text not null default 'open' check (status in ('open', 'accepted', 'declined', 'expired', 'failed')),
  tx_id      text,
  created_ms bigint not null
);
create index offers_round_player_idx on sharkbluff.offers (round_id, player_id);
create index offers_player_id_idx on sharkbluff.offers (player_id);
create index offers_plan_id_idx on sharkbluff.offers (plan_id);
comment on column sharkbluff.offers.tokens is 'DIAM units.';
comment on column sharkbluff.offers.price is 'Tinybars per whole DIAM.';

-- The Shark's inventory at round start and its result (PRP §6, ENS stats in Phase 4).
create table sharkbluff.shark_rounds (
  round_id          bigint primary key references sharkbluff.rounds (id),
  start_tinybars    bigint not null,
  start_units       bigint not null,
  start_price       bigint not null,
  baseline_tinybars bigint not null,
  end_pnl_tinybars  bigint,
  beat_crowd        boolean
);

-- The ledger records every on-chain action (AGENTS.md). Phase 2 adds the
-- Shark's round-start funding and HCS messages. This only widens the allowed
-- kinds: the replacement check is a superset and no row changes.
alter table sharkbluff.ledger
  drop constraint ledger_kind_check,
  add constraint ledger_kind_check check (kind in ('join', 'buy', 'sell', 'offer_accept', 'lock', 'unlock', 'payout',
    'shark_dump', 'shark_buy', 'fee_waive', 'fee_restore', 'shark_fund', 'hcs_message'));

-- Second barrier for the new tables (see the first migration).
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
