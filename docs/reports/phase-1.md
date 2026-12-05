# Phase 1 report: core loop

**Status: built and tested locally. Every testnet and Supabase check is BLOCKED (no credentials).**
Phase 0's testnet spikes have still not run. The owner asked for Phase 1 anyway ("do phase 1
only"), so this phase is built on the PRP's VERIFY assumptions. Section 6 lists what depends on
them, and the code detects the most important one (S1) at runtime.

## 1. Summary

What works now:

- **Core rules (`packages/core`, pure, no I/O)**, integer math throughout:
  - bonding curve: buy cost rounded up, refund rounded down, an exact "how many DIAM for X HBAR";
  - exit tax;
  - points: streak tiers, lazy settlement, lock multiplier with the 6.0 cap;
  - both forfeit modes, plus the exact sell-modal text from PRP §4.4;
  - lock planning;
  - snapshot commit/reveal (canonical JSON + SHA-256);
  - crash detection and survivor eligibility;
  - pro-rata payout with the remainder to the top scorer, and payout batching;
  - offer acceptance math;
  - the wire types shared by server and web.

  Every PRP §12 test item is covered.
- **Server, join:**
  - The handle is ENS-normalized; reserved names are refused.
  - The server creates an ED25519 custodial account, funded with START_HBAR by OPERATOR, with
    `maxAutomaticTokenAssociations = 1`.
  - The key is sealed with AES-256-GCM. The AAD binds it to its row.
  - The session token goes in an httpOnly cookie; only its sha256 is stored.
  - Joins are rate-limited. Repeated clicks and retries of one join attempt create one account.
  - The transaction ID is saved before submission. A recovery loop settles unknown outcomes from
    the receipt or the mirror node.
- **Server, trading:**
  - Each buy or sell is one atomic transfer, with the HBAR leg and the DIAM leg. The player signs;
    HOUSE pays the fee.
  - Trades run one at a time, so each is priced on the latest supply. A `requestId` makes
    retries safe.
  - The sell dry run returns the exact forfeit and tax text.
  - Each sell reads its record to confirm the tax POT actually received.
  - Every trade writes a ledger row, accrues points and applies the forfeit rules.
- **Server, other:**
  - Rounds: an admin starts one; it ends itself at end time.
  - `GET /api/state` returns the full state. `GET /api/stream` (SSE) sends the full state on
    connect, then diffs.
- **Web:**
  - Join page: handle input, loading state with seconds counter, error messages.
  - Play page:
    - a join confirmation with the account ID, the 20 HBAR funding, Hashscan links, and the ENS
      name shown as pending;
    - a price chart;
    - buy and sell, with the forfeit modal;
    - "My panel": balance, streak, multiplier, and a points ticker;
    - leaderboard, trade feed with Hashscan links, and a round timer.
  - Live updates over SSE; the session is restored after a reload.
- **Verified locally:**
  - 104 tests, 0 failures. That includes 17 integration tests that drive the real routes against
    a real PostgreSQL engine (PGlite) with a **fake** Hedera gateway.
  - Typecheck exit 0; web build exit 0.
  - Boot smoke test of the real entry point on a disposable local Postgres.
- **BLOCKED (no `.env.local`):** a real testnet join, buy and sell (`pnpm check:core-loop`), the
  measured join latency, and `pnpm db:migrate` / `pnpm db:check` against Supabase.

## 2. Files changed

- **packages/core:**
  - New:
    - `src/bigmath.ts`, `curve.ts`, `points.ts`, `forfeit.ts`, `locks.ts`, `snapshots.ts`,
      `survivor.ts`, `payout.ts`, `offers.ts`, `types.ts`;
    - one test file per module under `test/`.
  - Modified: `src/index.ts`; `package.json` (adds `@noble/hashes` 2.2.0, already in the
    lockfile through viem).
- **packages/hedera:**
  - Modified:
    - `tx.ts`: preset transaction IDs, `newTransactionId`, `lookupReceipt`;
    - `accounts.ts`: a `txId` option;
    - `keys.ts`: `generateCustodialKey`, `publicKeyRawOf`;
    - `mirror.ts`: `mirrorTokenBalance`;
    - `links.ts`: `txValidStartMs`, `TX_VALID_DURATION_MS`;
    - `test/offline.test.ts`: 3 tests added.
- **apps/server:**
  - Modified: `src/config.ts` (game, Hedera and server settings), `src/app.ts`, `src/index.ts`,
    `test/db.test.ts` (1 test added), `package.json` (workspace dependencies; exports
    `./chain` and `./server`).
  - New source:
    - `src/server.ts`, `src/handles.ts`, `src/chain/gateway.ts`, `src/db/tx.ts`;
    - `src/db/repos/` with `players`, `rounds`, `positions`, `streaks`, `ledger`, `chainOps`;
    - `src/game/` with `deps`, `bus`, `market`, `rounds`, `accrual`, `state`, `join`, `trading`,
      `recovery`;
    - `src/routes/` with `context`, `join`, `trade`, `state`, `admin`;
    - `src/security/crypto.ts`, `src/security/session.ts`, `src/lib/util.ts`.
  - New tests: `test/api.test.ts`, `test/handles.test.ts`, `test/security.test.ts`,
    `test/support/db.ts`, `test/support/fakeChain.ts`.
- **apps/web:**
  - Modified: `src/App.tsx`, `src/index.css`, `package.json`.
  - New:
    - `src/lib/api.ts`, `stream.ts`, `format.ts`;
    - `src/pages/Join.tsx`, `Play.tsx`;
    - `src/components/PriceChart.tsx`, `MyPanel.tsx`, `TradeBox.tsx` (with the forfeit modal),
      `Leaderboard.tsx` (also holds the trade feed).
- **Root:**
  - New: `supabase/migrations/20261204100000_core_loop.sql`, `scripts/check-core-loop.ts`,
    `docs/reports/phase-1.md`.
  - Modified: `package.json` (`check:core-loop`), `.env.example` (new settings), `README.md`,
    `docs/evidence.md`, `pnpm-lock.yaml`.

## 3. Commands run (actual output, verbatim)

### `pnpm test`

Exit 0. The header and every counter line, verbatim:

```

> shark-bluff@ test /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present test && tsx --test scripts/lib/*.test.ts

Scope: 5 of 6 workspace projects
packages/core test$ tsx --test test/*.test.ts
packages/hedera test$ tsx --test test/*.test.ts
packages/ens test$ tsx --test test/*.test.ts
...
packages/core test: ℹ tests 43
packages/core test: ℹ suites 0
packages/core test: ℹ pass 43
packages/core test: ℹ fail 0
packages/core test: ℹ cancelled 0
packages/core test: ℹ skipped 0
packages/core test: ℹ todo 0
packages/hedera test: ℹ tests 13
packages/hedera test: ℹ suites 0
packages/hedera test: ℹ pass 13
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
apps/server test: ℹ tests 42
apps/server test: ℹ suites 0
apps/server test: ℹ pass 42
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
packages/ens typecheck$ tsc --noEmit -p tsconfig.json
packages/hedera typecheck$ tsc --noEmit -p tsconfig.json
packages/core typecheck: Done
packages/ens typecheck: Done
packages/hedera typecheck: Done
apps/server typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck$ tsc --noEmit -p tsconfig.json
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
✓ 25 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.39 kB │ gzip:  0.26 kB
dist/assets/index-XSYe0AtF.css   16.54 kB │ gzip:  4.05 kB
dist/assets/index-C0_W9VVF.js   237.54 kB │ gzip: 73.94 kB

✓ built in 360ms
```

### Server boot smoke test

This was an ad-hoc script and was not committed. It:

1. Started a disposable PGlite Postgres on 127.0.0.1:54329.
2. Started `src/index.ts` with `DATABASE_SSL=disable`, `ADMIN_TOKEN` set and no Hedera settings.
3. Ran migrations with the real runner, restarted the server, and called the endpoints.

```
boot with pending migrations -> exit 1: [db] pending migration 20261203220000_private_schema.sql; pending migration 20261204100000_core_loop.sql. Run `pnpm db:migrate`.
migrate -> applied 20261203220000_private_schema.sql, 20261204100000_core_loop.sql
GET /api/health -> {"ok":true,"db":"up","chain":"not-configured"}
GET /api/state -> chain.configured=false me=null price=0.01 HBAR round=null
POST /api/join -> 503 {"error":"chain_unavailable","message":"Joining is unavailable: Hedera is not configured on this server."}
POST /api/admin/round/start -> 200 {"round":{"id":"1","status":"live","startMs":"1796420118193","endMs":"1796420238193","roundSeconds":120}}
GET /api/stream -> text/event-stream; charset=utf-8; first event 'state', round live, 120s
server stopped -> exit 0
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
- no topic ID;
- no measured testnet join latency.

`docs/evidence.md` has a Phase 1 entry that says so. The integration tests use a fake Hedera
gateway, so they prove the server's logic only, not Hedera or Supabase connectivity.

## 5. Schema changes

New migration `supabase/migrations/20261204100000_core_loop.sql`. No earlier migration was edited.

```sql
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
```

## 6. Deviations

1. **The phase gate was skipped on the owner's instruction.** Phase 1 was built before the Phase
   0 spikes ran. These parts depend on unverified spikes:
   - the sell tax (S1);
   - atomic two-party swaps (S3);
   - account-creation time and cost (S6).

   Each sell reads its transaction record. If the network assessed a different tax than
   predicted, the ledger row gets `taxMismatch: true` and a warning is logged.
2. **`positions` has one row per player.** PRP §10 keys it by player and round. The DIAM balance
   belongs to the account, not to a round. `round_id` is kept and means the round of the current
   lock (Phase 3).
3. **Points are stored as integer millipoints** in `streaks.unpaid_points` (BIGINT), so accrual
   stays exact.
4. **Additions to the §10 model:**
   - a `chain_ops` table: the write-ahead log of Hedera operations;
   - `players`: `status`, `public_key`, `join_request_id`, `start_tinybars`, `ready_at`;
   - `positions`: `tinybars`, `updated_ms`;
   - a `join` kind in `ledger`.
5. **When a streak starts:** when a balance goes from zero to positive, and at round start for
   current holders. Receiving tokens never resets a running streak (§4.3 is unchanged).
6. **"Settle on read" computes without writing.** Settlement is persisted only on balance
   changes, so frequent reads cannot cause rounding drift.
7. **The exit tax rounds down**, as Hedera's fractional fee does. The network computes it, so
   core mirrors the network rather than the "round up what they're charged" rule. Every sell
   checks it against the record.
8. **OPERATOR funds new players** with START_HBAR. The PRP names no funder for joins, and HOUSE's
   100 HBAR covers only about 4 players. This was an open question in Phase 0.
9. **Rounds are minimal.**
   - An admin starts a round; accrual stops at its end. Payout, the fee waiver and the cash-out
     window are Phase 3.
   - `/api/admin/bots` is not registered yet (Phase 2).
10. **No mirror reconciliation every 10 s yet** (PRP §5). A recovery loop resolves the server's
    own uncertain operations from the receipt, then the mirror. Full per-account reconciliation
    comes later.
11. **New settings:**
    - `GAME_MODE` (fast | live) for lock durations;
    - `TRUST_PROXY`;
    - `JOIN_LIMIT_PER_IP`, `JOIN_LIMIT_GLOBAL` and `JOIN_LIMIT_WINDOW_SECONDS`. The defaults are
      5 per address and 60 in total per 10 minutes.
12. **SSE diffs are per section**, not per field.
13. **Handles are 2 to 20 characters** after ENS normalization. Reserved: system names and the
    `bot-` prefix (for Phase 2 bots).
14. **A confirmed sell has no slippage guard.** It runs at the price when it executes. The
    previewed tax and forfeit do not depend on price; the refund can move.
15. **`@noble/hashes` is a new dependency of core**, for SHA-256. Core typechecks without Node
    types, so it cannot use `node:crypto`.

## 7. Search receipts

No line was removed from any committed test file:

```
$ git diff -U0 -- '*.test.ts' | rg -n '^-[^-]'; echo "exit $?"
exit 1
```

Secret scan of the repo (`node_modules`, `dist` and the lockfile excluded), run before this report
existed:

```
$ rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' --glob '!node_modules' --glob '!**/dist/**' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .; echo \"exit $?\"
./docs/reports/phase-0.md:461:  `rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .`
./apps/server/test/db.test.ts:41:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
./apps/server/test/config.test.ts:9:const SESSION_POOLER = `postgresql://postgres.abcdefghijklmnop:${ENCODED}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
./apps/server/test/config.test.ts:50:    DATABASE_URL: `postgresql://postgres:${ENCODED}@127.0.0.1:5433/sb_test`,
./apps/server/test/support/db.ts:22:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
exit 0
```

All five matches are fixtures, not secrets:

- `phase-0.md`: the pattern text of Phase 0's own scan.
- `config.test.ts`: two fake test URLs.
- `postgres:postgres@127.0.0.1`: the disposable PGlite database the tests start.

The web bundle contains no core runtime code (`web → core` is types only):

```
$ rg -c 'curveArea|maxUnitsForBudget|noble' apps/web/dist/assets/*.js; echo "exit $?"
exit 1
```

## 8. Risks, open questions, next steps

**To unblock testnet evidence, the owner fills `.env.local` locally (never in chat):**

- the operator keys and the Supabase settings described in the README;
- `ADMIN_TOKEN`.

Then run, in order: `pnpm run setup`, `pnpm db:migrate`, `pnpm db:check`, `pnpm spike:s1` …
`s6`, and `pnpm check:core-loop`. The last one prints the join, buy and sell tx IDs and the
measured join latency.

**Risks:**

- **S1:** under an inclusive fee, HOUSE (the treasury) might be exempt as the receiver. Then
  sells would not be taxed. The code detects this (`taxMismatch`); a fallback would still have
  to be chosen, for example an exclusive fee that the seller pays on top.
- **Untested on the network:**
  - preset transaction IDs through `submit`;
  - `lookupReceipt` for an unknown ID;
  - the mirror token-balance endpoint the server reads at boot.

  `check:core-loop` exercises all three.
- **One trade at a time:** about one consensus round trip per trade, a few seconds each. Phase 2
  bots may queue.
- **One server instance assumed:** the mutex, rate limiter and join de-duplication are in memory.
- **UI not checked in a browser.** It is built and typechecked, but a real join needs
  credentials.

**Open questions for the owner:**

1. Does the ENS prize require ENSv2? (Carried over from Phase 0.)
2. Is OPERATOR the right account to fund new players?
3. Should a confirmed sell be refused if the price moved too far since the preview?

**Next phase (Phase 2, only after "go"):**

- the Shark in scripted mode: plans, dumps, rumors, offers;
- crash detection with the survivor bonus;
- snapshots with commit/reveal on HCS;
- bots;
- the Shark feed and PnL in the UI.

The Phase 0 spikes should run before Phase 2: it builds on S2, S4 and S6.
