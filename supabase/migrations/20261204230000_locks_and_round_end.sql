-- Shark Bluff Phase 3: locks (freeze + scheduled unfreeze), the round-end
-- payout, the cash-out window (exit tax waived, then restored) and the mirror
-- reconciliation (PRP §4.5, §4.9, §5). Token units and *_ms are BIGINT.

-- Locks. frozen_until_ms, lock_tier, schedule_id and round_id exist since Phase 1.
alter table sharkbluff.positions
  add column chain_frozen   boolean not null default false,
  add column lock_tx_id     text,
  add column schedule_tx_id text,
  add column unlock_tx_id   text;
comment on column sharkbluff.positions.chain_frozen is
  'The DIAM relationship is frozen on Hedera: set when the freeze is confirmed, cleared when the unfreeze is.';
comment on column sharkbluff.positions.schedule_tx_id is
  'The ScheduleCreate transaction; the network runs the unfreeze itself as <schedule_tx_id>?scheduled.';

-- Round end (PRP §4.9): final points and payouts, then the cash-out window.
alter table sharkbluff.rounds
  add column pot_units       bigint check (pot_units >= 0),
  add column payout_hash     text,
  add column payouts_done_ms bigint,
  add column fee_waived_ms   bigint,
  add column cashout_ends_ms bigint,
  add column fee_restored_ms bigint;
comment on column sharkbluff.rounds.pot_units is 'POT''s DIAM units at round end, split pro rata by final points.';
comment on column sharkbluff.rounds.payout_hash is 'sha256 of the payout list posted on HCS in round_end.';

-- One row per player sharing the pot. The payout list on HCS is these rows.
create table sharkbluff.payouts (
  round_id  bigint not null references sharkbluff.rounds (id),
  player_id bigint not null references sharkbluff.players (id),
  points    bigint not null check (points > 0),
  units     bigint not null check (units >= 0),
  batch     integer,
  status    text not null check (status in ('pending', 'paid', 'failed', 'none')),
  tx_id     text,
  primary key (round_id, player_id)
);
create index payouts_player_id_idx on sharkbluff.payouts (player_id);
comment on column sharkbluff.payouts.points is 'Final millipoints (1 point = 1000).';
comment on column sharkbluff.payouts.units is 'DIAM units from POT; status none when the share rounds down to 0.';

-- New operation and ledger kinds: the ScheduleCreate behind each lock, and
-- DIAM transfers the server did not make, found by the mirror reconciliation
-- (PRP §5). Both replacement checks are supersets of the current ones: every
-- existing row still passes and none is changed.
alter table sharkbluff.chain_ops
  drop constraint chain_ops_kind_check,
  add constraint chain_ops_kind_check check (kind in ('account_create', 'buy', 'sell', 'offer_accept', 'lock', 'unlock',
    'payout', 'shark_dump', 'shark_buy', 'fee_waive', 'fee_restore', 'hcs_message', 'fund', 'unlock_schedule'));
alter table sharkbluff.ledger
  drop constraint ledger_kind_check,
  add constraint ledger_kind_check check (kind in ('join', 'buy', 'sell', 'offer_accept', 'lock', 'unlock', 'payout',
    'shark_dump', 'shark_buy', 'fee_waive', 'fee_restore', 'shark_fund', 'hcs_message', 'unlock_schedule', 'external'));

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
