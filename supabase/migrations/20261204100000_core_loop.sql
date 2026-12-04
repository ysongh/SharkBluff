-- Shark Bluff Phase 1: players, rounds, positions, streaks, the on-chain
-- operation log and the ledger (PRP §10). Token units, tinybars and *_ms
-- timestamps are BIGINT. Everything lives in the private 'sharkbluff' schema.

create table sharkbluff.players (
  id              bigint generated always as identity primary key,
  handle          text not null check (char_length(handle) between 1 and 64),
  kind            text not null default 'human' check (kind in ('human', 'bot')),
  status          text not null default 'creating' check (status in ('creating', 'ready', 'failed')),
  account_id      text unique check (account_id ~ '^0\.0\.[0-9]+$'),
  public_key      text not null,
  enc_key         text not null,
  ens_name        text,
  session_hash    text unique,
  join_request_id uuid unique,
  start_tinybars  bigint not null check (start_tinybars >= 0),
  created_at      timestamptz not null default now(),
  ready_at        timestamptz
);
-- A handle stays taken unless its join definitively failed.
create unique index players_handle_live_key on sharkbluff.players (handle) where status <> 'failed';

comment on column sharkbluff.players.handle is 'ENS-normalized (ENSIP-15) single label.';
comment on column sharkbluff.players.enc_key is
  'AES-256-GCM sealed private key. ENCRYPTION_KEY lives only in the server environment.';
comment on column sharkbluff.players.session_hash is 'sha256 of the session token. The token itself is never stored.';

create table sharkbluff.rounds (
  id                   bigint generated always as identity primary key,
  status               text not null check (status in ('live', 'cashout', 'ended')),
  start_ms             bigint not null,
  end_ms               bigint not null,
  params_json          jsonb not null,
  snapshot_commit      text,
  snapshot_reveal_json jsonb,
  created_at           timestamptz not null default now(),
  check (end_ms > start_ms)
);
-- PRP §15: no concurrent rounds.
create unique index rounds_one_open_key on sharkbluff.rounds ((true)) where status in ('live', 'cashout');

-- One row per player: the DIAM balance belongs to the account, not to a round.
create table sharkbluff.positions (
  player_id       bigint primary key references sharkbluff.players (id),
  token_units     bigint not null default 0 check (token_units >= 0),
  tinybars        bigint not null default 0 check (tinybars >= 0),
  round_id        bigint references sharkbluff.rounds (id),
  frozen_until_ms bigint,
  lock_tier       text check (lock_tier in ('S', 'M', 'L')),
  schedule_id     text,
  updated_ms      bigint not null
);
create index positions_round_id_idx on sharkbluff.positions (round_id);
comment on column sharkbluff.positions.round_id is 'Round of the current lock (Phase 3); null when unlocked.';
comment on column sharkbluff.positions.tinybars is 'HBAR balance from the server''s own receipts.';

create table sharkbluff.streaks (
  player_id        bigint not null references sharkbluff.players (id),
  round_id         bigint not null references sharkbluff.rounds (id),
  streak_start_ms  bigint,
  unpaid_points    bigint not null default 0 check (unpaid_points >= 0),
  last_settled_ms  bigint not null,
  best_streak_s    bigint not null default 0,
  crashes_survived integer not null default 0,
  primary key (player_id, round_id)
);
create index streaks_round_id_idx on sharkbluff.streaks (round_id);
comment on column sharkbluff.streaks.unpaid_points is 'Millipoints (1 point = 1000).';
comment on column sharkbluff.streaks.streak_start_ms is 'Null while the player holds no DIAM.';

-- Every Hedera operation is written here, with its transaction ID, BEFORE it
-- is submitted, so an uncertain outcome can be recovered from the receipt or
-- the mirror node.
create table sharkbluff.chain_ops (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('account_create', 'buy', 'sell', 'offer_accept', 'lock', 'unlock',
                 'payout', 'shark_dump', 'shark_buy', 'fee_waive', 'fee_restore', 'hcs_message', 'fund')),
  status       text not null default 'pending' check (status in ('pending', 'success', 'failed', 'unknown')),
  player_id    bigint references sharkbluff.players (id),
  tx_id        text not null unique,
  request_id   uuid unique,
  request_json jsonb not null default '{}'::jsonb,
  result_json  jsonb,
  error        text,
  created_ms   bigint not null,
  updated_ms   bigint not null
);
create index chain_ops_player_id_idx on sharkbluff.chain_ops (player_id);
create index chain_ops_open_idx on sharkbluff.chain_ops (created_ms) where status in ('pending', 'unknown');

create table sharkbluff.ledger (
  id          bigint generated always as identity primary key,
  ts_ms       bigint not null,
  tx_id       text not null,
  kind        text not null check (kind in ('join', 'buy', 'sell', 'offer_accept', 'lock', 'unlock', 'payout',
                'shark_dump', 'shark_buy', 'fee_waive', 'fee_restore')),
  player_id   bigint references sharkbluff.players (id),
  token_units bigint not null default 0,
  tinybars    bigint not null default 0,
  fee_units   bigint not null default 0,
  json        jsonb not null default '{}'::jsonb,
  -- Recording the same transaction twice (e.g. by recovery) is a no-op.
  constraint ledger_tx_kind_player_key unique nulls not distinct (tx_id, kind, player_id)
);
create index ledger_player_id_idx on sharkbluff.ledger (player_id);
create index ledger_ts_ms_idx on sharkbluff.ledger (ts_ms);
comment on column sharkbluff.ledger.token_units is 'DIAM units from the player''s side: + received, - sent.';
comment on column sharkbluff.ledger.tinybars is 'Tinybars from the player''s side: + received, - paid.';

-- Second barrier (the first migration already revoked schema USAGE): the Data
-- API roles get no privileges on these tables or their identity sequences.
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
