# Phase 3 report: locks, tips and round end

**Status: built and tested locally. Every testnet and Supabase check is BLOCKED (no credentials).**
The Phase 0 spikes, the Phase 1 testnet check and the new `pnpm e2e` have still not run. Phase 3
adds the parts of the PRP that lean hardest on the unverified Hedera assumptions (S2, S4, S6, and
S1 for payouts). Section 6 says what depends on each one.

## 1. Summary

What works now:

- **Locks (PRP §4.5):**
  - `POST /api/lock {tier}`. S, M and L last 5%, 15% and 30% of the round for 1.5x, 2x and 3x. A
    lock must end `CASHOUT_BUFFER` (60 s) before the round ends and needs at least `MIN_HOLD` DIAM.
  - HOUSE (freeze key) freezes the player's DIAM on Hedera, so the player truly cannot sell. The
    streak is settled at the freeze, so the multiplier counts from then on.
  - A long-term scheduled `TokenUnfreeze` (`waitForExpiry`) is created to run at the lock end. Its
    schedule ID and Hashscan link are shown, and a `lock` message with the schedule ID goes to HCS.
  - A keeper, on its own 1 s loop, confirms on the mirror node that the network ran the unfreeze.
    If there is no schedule, or it has not run 15 s after the lock end, the server unfreezes the
    account itself and posts `unlock` with that transaction ID: the PRP's S2 fallback, always on.
  - An admin ending a round early unfreezes open locks at once, so payouts can reach them.
  - Locked players cannot trade (409) and get no Shark offers. Diamond bots take an M lock in the
    first half of each round.
- **Tips for loyal holders (PRP §4.8):** when the Shark runs a planned dump or offer, every person
  with a streak multiplier of 2.0 or more gets the plan's intent in their own `me` state:
  "Shark shakeout — it plans to buy back within ~{n}s" or "Shark real exit". A tip lasts until the
  plan's reveal time and never appears in shared state.
- **Round end (PRP §4.9),** as a sequence that picks up again after a restart:
  1. Accrual stops at the round end. An early admin end moves `end_ms` back to the actual end;
     streak tiers keep using the planned round length.
  2. Once no trade of the round has an unknown outcome, every streak is settled. POT's DIAM is
     split pro rata by final points, with the remainder to the top scorer. The list and its hash
     are stored.
  3. POT sends the payouts in batches (`PAYOUT_BATCH_SIZE`, 9) and pays their fees.
  4. HCS gets the payout list in `round_payouts` parts of at most 1 KB, then `round_end` (pot,
     payout hash, Shark P&L).
  5. HOUSE clears the token's custom fees and the cash-out window opens (`CASHOUT_SECONDS`, 120).
     Sells are tax-free and forfeit nothing. Buys, locks and a new round wait; the Shark and bots
     sit out.
  6. When the window closes, the 20% exit tax is restored and the round is `ended`.
  - Every Hedera operation is written ahead and covered by recovery. Payouts and both fee switches
    run in the trade queue, so no trade is priced on one side of a switch and executed on the other.
- **Verify (PRP §9):**
  - `GET /api/rounds/:id/verify` returns the commits, reveals, payouts and the round's HCS
    messages. Secrets are served only after their HCS reveal; the SQL itself returns null before.
  - The `/verify/<round>` page re-reads the round's messages from the public mirror node in the
    browser. It then recomputes the snapshot commit, every Shark plan commit (and checks that it was
    committed before the plan's first action), the payout hash and the pro-rata split.
  - The page has its own implementation of these checks; a test pins it to core's.
- **Mirror reconciliation (PRP §5):** every 10 s, player DIAM balances are compared with the mirror
  node. A difference that the mirror's recent transactions explain exactly is recorded in the
  ledger as `external`; an outflow forfeits points like a sell, and an inflow never resets a streak.
- **`pnpm e2e`:** a fast round (180 s) with bots on testnet through the real server: a lock and its
  scheduled unfreeze, payouts, a tax-free sell in the cash-out window, and the Verify checks. It
  prints PASS/FAIL and every transaction ID.
- **UI:**
  - a lock panel with tiers, countdown, and the freeze, schedule and unfreeze links;
  - the tip banner;
  - a round-end panel: pot, payout hash, Shark P&L, your payout with its Hashscan link, a cash-out
    countdown and a Verify link;
  - buy and sell buttons that follow the cash-out rules;
  - the Verify page.
- **Verified locally:**
  - 156 tests, 0 failures. New since Phase 2: 12 integration tests on a real PostgreSQL engine
    (PGlite) with a **fake** Hedera gateway, 4 core, 4 hedera (offline) and 3 web.
  - Typecheck exit 0; build exit 0.
  - A boot smoke test of the real entry point with the new migration.
- **BLOCKED (no `.env.local`):** everything on Hedera testnet and Supabase.

## 2. Files changed

- **packages/core:**
  - `src/payout.ts`: `PayoutLine`, `payoutHash`, `payoutLinesMatchSplit`.
  - `src/shark.ts`: `LOYAL_STREAK_MULTIPLIER`, `isLoyal`, `tipText`.
  - `src/curve.ts`: `NO_TAX`.
  - `src/types.ts`: `LockInfo`, `LockRequest`, `LockResult`, `TipInfo`, `PayoutInfo`, `RoundResult`, the Verify types, `MeState.tip` / `payout`, `RoundInfo.cashoutEndsMs` / `result`, `MarketInfo.taxWaived`, lock tiers in `rules`.
  - Tests: `test/payout.test.ts`, `test/shark.test.ts`, `test/curve.test.ts` (tests added, none removed).
- **packages/hedera:**
  - `src/mirror.ts`: `mirrorSchedule`, `tokenMovements`, `mirrorTokenMovements`.
  - `src/links.ts`: `fromMirrorTxId`.
  - `src/tx.ts`: receipt lookups return the schedule ID.
  - `test/offline.test.ts`: 4 tests added.
- **apps/server:**
  - New:
    - `src/game/locks.ts`, `settlement.ts`, `reconcile.ts`, `verify.ts`;
    - `src/shark/tips.ts`;
    - `src/db/repos/payouts.ts`;
    - `src/routes/locks.ts`, `verify.ts`;
    - `test/phase3.test.ts`.
  - Modified:
    - `src/chain/gateway.ts`: POT as a party, freeze / unfreeze / scheduled unfreeze / schedule state / exit-tax switch, mirror balances and movements;
    - `src/config.ts`: `POT_KEY` required, `CASHOUT_SECONDS`, `PAYOUT_BATCH_SIZE`, `PAYOUT_TO_BOTS`;
    - `src/game/`: `rounds` (cash-out phase), `trading` (cash-out rules, round attribution, freeze check), `accrual` (lock settlement, planned round length), `state`, `recovery`, `market`;
    - `src/shark/`: `service` (tips), `summary` (no offers to locked players);
    - `src/bots/`: `runner` (diamond lock), `personas` (comment);
    - repositories: `positions`, `rounds`, `chainOps`, `ledger`, `sharkPlans`;
    - `src/routes/context.ts`, `src/chain/hcsLog.ts`, `src/server.ts`.
  - Tests:
    - `test/support/fakeChain.ts`: freezes, schedules that run at their time, the fee switch, POT signatures, movement history;
    - `test/phase2.test.ts`: one setup line, see §6.
- **apps/web:**
  - New:
    - `src/components/LockPanel.tsx`, `RoundEnd.tsx`;
    - `src/pages/Verify.tsx`, `src/lib/verify.ts`;
    - `test/verify.test.ts`, `tsconfig.test.json`.
  - Modified:
    - `src/App.tsx`: the `/verify` route;
    - `src/pages/Play.tsx`;
    - `src/components/TradeBox.tsx`, `MyPanel.tsx`, `PriceChart.tsx`;
    - `src/lib/api.ts`;
    - `package.json`: a test script, plus `tsx` and `@types/node` as dev dependencies.
- **Root:**
  - New: `supabase/migrations/20261204230000_locks_and_round_end.sql`, `scripts/e2e-testnet.ts`, `docs/reports/phase-3.md`.
  - Modified: `package.json` (`e2e`), `pnpm-lock.yaml` (the two web dev dependencies), `.env.example`, `README.md`, `docs/evidence.md`.

## 3. Commands run (actual output, verbatim)

### `pnpm test`

Exit 0. The header, each package's start line and every counter line, verbatim:

```

> shark-bluff@ test /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present test && tsx --test scripts/lib/*.test.ts

Scope: 5 of 6 workspace projects
packages/core test$ tsx --test test/*.test.ts
packages/ens test$ tsx --test test/*.test.ts
packages/hedera test$ tsx --test test/*.test.ts
apps/server test$ tsx --test test/*.test.ts
apps/web test$ tsx --test test/*.test.ts
...
packages/core test: ℹ tests 52
packages/core test: ℹ suites 0
packages/core test: ℹ pass 52
packages/core test: ℹ fail 0
packages/core test: ℹ cancelled 0
packages/core test: ℹ skipped 0
packages/core test: ℹ todo 0
packages/hedera test: ℹ tests 18
packages/hedera test: ℹ suites 0
packages/hedera test: ℹ pass 18
packages/hedera test: ℹ fail 0
packages/hedera test: ℹ cancelled 0
packages/hedera test: ℹ skipped 0
packages/hedera test: ℹ todo 0
packages/ens test: ℹ tests 3
packages/ens test: ℹ suites 0
packages/ens test: ℹ pass 3
packages/ens test: ℹ fail 0
packages/ens test: ℹ cancelled 0
packages/ens test: ℹ skipped 0
packages/ens test: ℹ todo 0
apps/web test: ℹ tests 3
apps/web test: ℹ suites 0
apps/web test: ℹ pass 3
apps/web test: ℹ fail 0
apps/web test: ℹ cancelled 0
apps/web test: ℹ skipped 0
apps/web test: ℹ todo 0
apps/server test: ℹ tests 77
apps/server test: ℹ suites 0
apps/server test: ℹ pass 77
apps/server test: ℹ fail 0
apps/server test: ℹ cancelled 0
apps/server test: ℹ skipped 0
apps/server test: ℹ todo 0
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### `pnpm typecheck`

Exit 0.

```
> shark-bluff@ typecheck /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present typecheck && tsc --noEmit -p tsconfig.json

Scope: 5 of 6 workspace projects
packages/core typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
packages/hedera typecheck$ tsc --noEmit -p tsconfig.json
packages/ens typecheck$ tsc --noEmit -p tsconfig.json
packages/hedera typecheck: Done
packages/core typecheck: Done
packages/ens typecheck: Done
apps/web typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
apps/server typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck: Done
apps/server typecheck: Done
```

### `pnpm build`

Exit 0.

```
> shark-bluff@ build /Users/yousonghou/Desktop/SharkBluff
> pnpm --filter @shark-bluff/web build


> @shark-bluff/web@0.0.0 build /Users/yousonghou/Desktop/SharkBluff/apps/web
> vite build

vite v8.4.0 building client environment for production...
transforming...
✓ 32 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.39 kB │ gzip:  0.26 kB
dist/assets/index-W45TdDcW.css   20.49 kB │ gzip:  4.63 kB
dist/assets/index-D3h0aWkg.js   261.05 kB │ gzip: 80.28 kB

✓ built in 232ms
```

### Server boot smoke test

This was an ad-hoc script and was not committed. It:

1. Started a disposable PGlite Postgres.
2. Started `src/index.ts` (with its background loops) with no Hedera settings.
3. Ran the migrations with the real runner, restarted the server, and called the endpoints.

```
boot with pending migrations -> exit 1: [db] pending migration 20261203220000_private_schema.sql; pending migration 20261204100000_core_loop.sql; pending migration 20261204180000_shark_and_events.sql; pending migration 20261204230000_locks_and_round_end.sql. Run `pnpm db:migrate`.
migrate -> applied 20261203220000_private_schema.sql, 20261204100000_core_loop.sql, 20261204180000_shark_and_events.sql, 20261204230000_locks_and_round_end.sql
GET /api/health -> {"ok":true,"db":"up","chain":"not-configured"}
GET /api/state -> chain.configured=false me=null shark=null events={"topicId":null,"topicUrl":null,"snapshot":null,"crash":null}
POST /api/join -> 503 {"error":"chain_unavailable","message":"Joining is unavailable: Hedera is not configured on this server."}
POST /api/lock (no session) -> 401 {"error":"not_joined","message":"Join with a handle first."}
POST /api/admin/round/start -> 200 {"round":{"id":"1","status":"live","startMs":"1796446810217","endMs":"1796446930217","roundSeconds":120,"cashoutEndsMs":null,"result":null}}
GET /api/state -> round live; rules.lockTiers [{"tier":"S","durationMs":6000,"multiplier":"1.5"},{"tier":"M","durationMs":18000,"multiplier":"2"},{"tier":"L","durationMs":36000,"multiplier":"3"}]; market.taxWaived=false
GET /api/rounds/1/verify -> 200; snapshot commit prefix 89bc1ad2df; reveal=null; payouts 0
GET /api/stream -> text/event-stream; charset=utf-8; first event 'state'
POST /api/admin/round/end -> 200 {"round":{"id":"1","status":"ended","startMs":"1796446810217","endMs":"1796446810254","roundSeconds":120,"cashoutEndsMs":null,"result":null}}
GET /api/state -> round ended; result {"potDiam":"0","payoutHash":"759ba9b9cb734871bcca51075bc5228b6febf0e63aa2824737cfd8216955f9ff","winners":0,"paid":0,"payoutsDone":true,"sharkPnlHbar":null}
GET /api/rounds/999/verify -> 404 {"error":"no_round","message":"Round not found."}
server stopped -> exit 0
```

### `pnpm e2e`

Exit 2.

```
> shark-bluff@ e2e /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/e2e-testnet.ts

=== E2E: a fast round with bots on testnet through the real server
--- E2E transaction IDs (0):
=== E2E RESULT: BLOCKED (DATABASE_URL is required (Supabase Postgres, or a local Postgres with DATABASE_SSL=disable))
 ELIFECYCLE  Command failed with exit code 2.
```

### `pnpm check:core-loop`

Exit 2.

```
> shark-bluff@ check:core-loop /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/check-core-loop.ts

=== P1: core loop on testnet: join, buy, sell through the real server
--- P1 transaction IDs (0):
=== P1 RESULT: BLOCKED (DATABASE_URL is required (Supabase Postgres, or a local Postgres with DATABASE_SSL=disable))
 ELIFECYCLE  Command failed with exit code 2.
```

### `pnpm db:migrate`

Exit 2.

```
> shark-bluff@ db:migrate /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-migrate.ts

BLOCKED: DATABASE_URL is not set: add the Supabase connection string to .env.local (README: Supabase connection setup)
 ELIFECYCLE  Command failed with exit code 2.
```

### `pnpm db:check`

Exit 2.

```
> shark-bluff@ db:check /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-check.ts

BLOCKED: DATABASE_URL is not set: add the Supabase connection string to .env.local (README: Supabase connection setup)
 ELIFECYCLE  Command failed with exit code 2.
```

## 4. Testnet evidence

None. No transaction was submitted, because every chain step is BLOCKED on credentials:

- no tx IDs;
- no schedule IDs;
- no topic messages;
- no Hashscan links.

`docs/evidence.md` has a Phase 3 entry that says so. The integration tests use a fake Hedera
gateway, so they prove the server's logic only, not Hedera or Supabase connectivity.

## 5. Schema changes

New migration `supabase/migrations/20261204230000_locks_and_round_end.sql`. No earlier migration
was edited.

It does three things:

- adds columns to `positions` (lock state) and `rounds` (round-end state);
- adds a `payouts` table;
- **replaces two check constraints with wider ones:**
  - `chain_ops_kind_check` gains `unlock_schedule`;
  - `ledger_kind_check` gains `unlock_schedule` and `external`.

As in Phase 2, each replacement allows everything the old check did, so no row is touched.

```sql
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
```

## 6. Deviations

1. **Unverified assumptions (the phase gate).** None of these has run on testnet yet.
   - **S2 (scheduled unfreeze):** the timer fallback is always on. If long-term scheduling is off
     on testnet, every lock still ends on time, but no schedule link appears.
   - **S4 (clearing and restoring the fee schedule):** the PRP lists no fallback. After 5 rejected
     attempts to clear the fee, the round closes without a cash-out window. A rejected restore is
     retried every tick, because a new round must not start untaxed.
   - **S6 (transfer-list size):** payout batches default to 9 recipients (one debit plus 9 credits).
   - **S1 (POT-sent transfers are not taxed):** every payout's record is checked. A taxed payout
     logs a warning and stores the tax in the ledger row.
2. **Three bugs in earlier phases' code, fixed:**
   - **Lock settlement (Phase 1 `accrual.ts`):** the lock multiplier was applied only if the lock
     was still active at settlement time. A lock that ended before the next balance change lost its
     multiplier. Settlement now uses the lock's end time, and the lock's start is always settled.
   - **Round length:** it was derived from `end_ms − start_ms`. Moving `end_ms` back on an early end
     would have shortened every streak tier after the fact. A test caught this: final points came
     out 35–38% too high. The length now comes from the planned `roundSeconds` stored at round
     start (every round since Phase 1 stores it).
   - **Early admin end:** Phase 1 and 2 left `end_ms` at the planned end, so points kept accruing on
     read after an early end. `end_ms` now moves back to the actual end.
3. **One Phase 2 test changed (setup only):** "a second round tops the Shark up…" started round 2
   five seconds after round 1 ended. Phase 3 does not allow a new round during round 1's cash-out
   window, so the test now advances past the window and ticks the game clock first. No assertion
   changed (§7).
4. **`round_end` timing:** it is posted right after the payouts, before the fee waiver, so the
   result is public while the window is open. PRP §4.9 lists it in step 5 without a time.
5. **"Chunked details":** the payout list goes out as separate `round_payouts` messages of at most
   1 KB each, not as one SDK-chunked message. Every message stays a single verifiable transaction,
   as in Phase 2.
6. **Cash-out rules:**
   - Selling is closed while the round settles (payouts) and after the window ends until the
     restore is confirmed.
   - The window's length counts from the confirmed waiver, so players always get the full 120 s.
   - Selling in the window forfeits nothing: final points are already paid.
7. **Locks need at least `MIN_HOLD` (10 DIAM).** The PRP sets no minimum; this keeps HOUSE from
   paying freeze and schedule fees for dust.
8. **Tips:**
   - only people get them, not bots;
   - only planned dumps and offers trigger them;
   - they live in server memory until the plan's reveal time.
9. **Payout list:** it holds every player who shares the pot. Zero-unit shares are listed with
   status `none`. With `PAYOUT_TO_BOTS=false`, bots keep their points but are left out of the list.
10. **ENS record updates at round end** (PRP §4.9 step 6) wait for Phase 4, which adds ENS.
11. **The Verify page's checks are a second implementation** in `apps/web/src/lib/verify.ts`,
    because the web app may import only types from core. `apps/web/test/verify.test.ts` checks it
    against core.
12. **Message order:** `lock` goes to HCS after the schedule is created, so it can carry the
    schedule ID. The freeze transaction comes first.
13. **Reconciliation limits:**
    - player accounts only;
    - accounts with server activity in the last 30 s, or an unresolved operation, are skipped;
    - a difference is applied only when the account's last 25 mirror transactions explain it exactly.
14. **The lock keeper runs outside the game clock** and reads schedule state from the mirror only,
    because the SDK keeps retrying a receipt query for a transaction that has not run yet. A slow
    Hedera call therefore never delays snapshots or the round end.
15. **`pnpm e2e` is in this phase.** PRP §12 lists it without a phase, and a full round exists only
    now. Defaults: 180 s round, 4 bots.
16. **The server now requires `POT_KEY`**, because POT sends the payouts. `pnpm run setup` already
    writes it.

## 7. Search receipts

Lines removed from committed test files:

```
$ git diff -U0 -- '*.test.ts' | grep -n '^-[^-]'; echo "exit $?"
6:-  now += 5_000;
30:-import { batches, splitPot } from '../src/payout.ts';
exit 0
```

Neither is an assertion:

- `now += 5_000;` is the Phase 2 setup line explained in §6.3.
- The payout test's import line was replaced by a wider one importing the new functions.

Tables that existed before this phase, checked before adding one:

```
$ rg -n 'create table' supabase/migrations; echo "exit $?"
supabase/migrations/20261204180000_shark_and_events.sql:12:create table sharkbluff.hcs (
supabase/migrations/20261204180000_shark_and_events.sql:25:create table sharkbluff.crashes (
supabase/migrations/20261204180000_shark_and_events.sql:42:create table sharkbluff.shark_plans (
supabase/migrations/20261204180000_shark_and_events.sql:57:create table sharkbluff.offers (
supabase/migrations/20261204180000_shark_and_events.sql:76:create table sharkbluff.shark_rounds (
supabase/migrations/20261204230000_locks_and_round_end.sql:28:create table sharkbluff.payouts (
supabase/migrations/20261204100000_core_loop.sql:5:create table sharkbluff.players (
supabase/migrations/20261204100000_core_loop.sql:28:create table sharkbluff.rounds (
supabase/migrations/20261204100000_core_loop.sql:43:create table sharkbluff.positions (
supabase/migrations/20261204100000_core_loop.sql:57:create table sharkbluff.streaks (
supabase/migrations/20261204100000_core_loop.sql:74:create table sharkbluff.chain_ops (
supabase/migrations/20261204100000_core_loop.sql:91:create table sharkbluff.ledger (
exit 0
```

None of them fits the payout list:

- `ledger` records transfers once they happen.
- Payouts need the computed allocation list stored first (all players who share the pot, their
  final points, zero shares and batch numbers). That list is what gets hashed and posted, and
  recovery resends from it.

Secret scan of the repo. `node_modules`, `dist`, the lockfile and `docs/reports` are excluded; the
earlier reports only quote earlier scans, and their match counts follow:

```
$ rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' --glob '!node_modules' --glob '!**/dist/**' --glob '!docs/reports/**' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .; echo "exit $?"
./apps/server/test/config.test.ts:9:const SESSION_POOLER = `postgresql://postgres.abcdefghijklmnop:${ENCODED}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
./apps/server/test/config.test.ts:50:    DATABASE_URL: `postgresql://postgres:${ENCODED}@127.0.0.1:5433/sb_test`,
./apps/server/test/db.test.ts:41:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
./apps/server/test/support/db.ts:22:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
exit 0
$ rg -c -i -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' docs/reports; echo "exit $?"
docs/reports/phase-2.md:12
docs/reports/phase-1.md:6
docs/reports/phase-0.md:1
exit 0
```

The four hits outside `docs/reports` are test fixtures:

- `config.test.ts` has fake URLs;
- `postgres:postgres@127.0.0.1` is the disposable PGlite database the tests start.

The report hits are the earlier reports quoting these same scans.

The web bundle contains no core runtime code (`web → core` is types only). The first version of
this check also searched for `payoutHash`. That matched three times, because `payoutHash` is a
field name in the API and HCS JSON that the round-end panel and the Verify page read, not a core
function. The check below uses core-only function names:

```
$ rg -c 'curveArea|maxUnitsForBudget|noble|checkCrash|drawSnapshotTimes|clampDumpUnits|splitPot' apps/web/dist/assets/*.js; echo "exit $?"
exit 1
```

## 8. Risks, open questions, next steps

**To unblock testnet evidence**, fill `.env.local` locally (never in chat): `OPERATOR_ID`,
`OPERATOR_KEY`, `DATABASE_URL` and `DATABASE_CA_CERT`. Then, in order:

1. `pnpm run setup`
2. `pnpm db:migrate`, `pnpm db:check`
3. `pnpm spike:s1` … `s6`
4. `pnpm check:core-loop`
5. `pnpm e2e`

I can run all of these once the file exists; none of them prints a key.

**Risks:**

- **Nothing has run on testnet yet.** Phase 3 adds freezes, long-term schedules, fee-schedule
  updates and POT payouts on top of the untested signing shapes from Phases 1 and 2.
- **S2:** if long-term scheduling is not enabled on testnet, the demo loses the "scheduled unfreeze
  on Hashscan" beat; the timer fallback keeps locks working.
- **S4:** if HOUSE cannot clear the fee schedule, there is no cash-out window.
- **Mirror lag:** unlocks are confirmed about 5–15 s after the lock end, and the Verify page marks
  the newest messages "not on the mirror yet".
- **Browser reads of the mirror node:** the Verify page assumes the public mirror REST API allows
  cross-origin reads. This was not testable here. If it doesn't, the page falls back to the
  server's copy and says so.
- **Testnet HBAR for `pnpm e2e`:** 4 bots × 20 HBAR, the Shark's top-up (up to 200 HBAR) and fees.
- **One server instance assumed:** the trade queue, timers, tips and the Shark's state live in
  memory.

**Open questions for the owner:**

1. Should bots share the pot (the current default), or only people (`PAYOUT_TO_BOTS=false`)?
2. Carried over from Phase 2:
   - `CRASH_DROP_PCT=6` for demo rounds?
   - Is topping up the Shark at round start right?
   - Does the ENS prize require ENSv2?
   - Should OPERATOR fund players and bots?
   - Should a sell be refused if the price moved since the preview?

**Next phase (Phase 4, only after "go"):**

- ENS:
  - setup and join-time subnames;
  - round-end record updates (an `ens_jobs` queue fed by the settlement);
  - live reads.
- LLM Shark mode, through the same `runTool` validation path the scripted Shark uses.
- Polish.
- Deploy: web to Netlify, server to Railway, Render or Fly.
- One full fast round on the deployed stack, with tx IDs (`pnpm e2e` against the deployed
  configuration).

The testnet runs above should come first.
