# Phase 2 report: the Shark and events

**Status: built and tested locally. Every testnet and Supabase check is BLOCKED (no credentials).**
Neither the Phase 0 spikes nor the Phase 1 testnet check has run yet. The owner said "go" for
Phase 2, so it builds on the same unverified VERIFY assumptions. Section 6 lists what depends on
them.

## 1. Summary

What works now:

- **The Shark (scripted mode, PRP §6):**
  - It has its own account (SHARK), which pays for its own trades and HCS messages.
  - At round start it is topped up to `SHARK_START_TOKENS` / `SHARK_START_HBAR` in one atomic
    transfer: HBAR from OPERATOR, DIAM from HOUSE. Its round baseline is recorded and its PnL
    is live.
  - Each tick it builds a state summary and makes a scripted decision. The decision becomes a
    tool call that is validated with zod, has its limits enforced again by core, and then runs.
    Every decision is logged to HCS, waits included.
  - **Plan:** the plan's hash is on HCS before any dump or offer, and the plan is revealed after
    its horizon (or at round end). Anyone can recompute the hash.
  - **Dump / buy:** one atomic transfer with HOUSE, taxed like anyone else, at most 10% of its
    DIAM (dump) or HBAR (buy) per tick.
  - **Rumors:** fiction about this game only, with an `[in-game]` prefix. Every rumor passes the
    rumor filter: no real names, tokens, companies, links, mentions, abuse or player handles.
  - **Offers:** go to top-streak players at 10–25% above market, at most 3 per player per round,
    and they expire. Accepting is one atomic transfer: the player's DIAM goes to SHARK (20% taxed
    to POT), SHARK's HBAR goes to the player, and the player forfeits points.
- **Crashes and the survivor bonus (§4.7):**
  - A crash opens on a drop of at least `CRASH_DROP_PCT` below the trailing 60 s max. Only one
    is open at a time, with a cooldown between them.
  - Holders of at least `MIN_HOLD` at crash start who send nothing during the window get
    balance × `SURVIVOR_BONUS_SECONDS` points, and their `crashes_survived` goes up by 1.
  - `crash_start` and `crash_end` go to HCS.
- **Surprise snapshots (§4.6):**
  - The times are drawn at round start; the commit goes to HCS in `round_start` and the secret
    stays in the database.
  - Each time pays every holder of at least `MIN_HOLD` once, and a `snapshot_hit` goes to HCS.
  - At round end the reveal goes to HCS and recomputes to the commit.
- **Bots (§4.10):**
  - `POST /api/admin/bots` creates custodial bots (`bot-paper|diamond|swing|herd-<n>`), funded
    like people.
  - A runner trades for them through the normal trade path during live rounds, and backs off
    while people's trades are queued.
- **HCS log:** one canonical-JSON message per event. Each is written ahead like any other
  on-chain operation, recorded in `hcs` (with its sequence number) and in `ledger`, and covered
  by recovery.
- **Game clock:** a 1 s tick runs snapshots, crash closes and round end.
- **UI:**
  - a Shark panel: labeled as the adversary, with live PnL and an action feed with Hashscan links;
  - offer cards with the exact cost, to accept or decline;
  - a snapshot badge: "Next snapshot: hidden — commit {first 10 hex}…";
  - a crash banner with a countdown, and the HCS topic link;
  - the Shark's trades in the trade feed.
- **Verified locally:**
  - 133 tests, 0 failures. That includes 12 Phase 2 integration tests on a real PostgreSQL engine
    (PGlite) with a **fake** Hedera gateway.
  - Typecheck exit 0; build exit 0.
  - A boot smoke test of the real entry point.
- **BLOCKED (no `.env.local`):** everything on Hedera testnet and Supabase.

## 2. Files changed

- **packages/core:**
  - New: `src/shark.ts` (limits, PnL, baseline, top-up, plan commit/reveal), `test/shark.test.ts`.
  - Modified:
    - `src/survivor.ts`: the trailing max now includes the price in effect when the window opens;
    - `src/types.ts`: Shark, offers, events, trade kinds;
    - `src/index.ts`;
    - `test/survivor.test.ts` (see §6 and §7).
- **packages/hedera:**
  - Modified:
    - `src/hcs.ts`: `buildTopicMessage`, a 1 KB single-chunk limit;
    - `src/tx.ts`: the receipt lookup returns the topic sequence number;
    - `test/offline.test.ts`: 1 test added.
- **apps/server:**
  - New source:
    - `src/shark/`: `service`, `scripted`, `tools`, `summary`, `rumorFilter`, `rumors`, `inventory`;
    - `src/bots/`: `personas`, `runner`;
    - `src/game/`: `snapshots`, `crashes`, `clock`;
    - `src/chain/hcsLog.ts`;
    - `src/db/repos/`: `hcs`, `crashes`, `offers`, `sharkPlans`, `sharkRounds`;
    - `src/routes/offers.ts`.
  - Modified source:
    - `src/chain/gateway.ts`: transfers with any payer and co-signers, HCS messages, the Shark's
      balances;
    - `src/config.ts`;
    - `src/game/`: `trading` (Shark trades and offers), `join` (bots), `rounds` (hooks, clock-based
      end), `state`, `recovery`, `market`, `accrual`, `bus`, `deps`;
    - repositories: `rounds`, `ledger`, `players`, `streaks`, `chainOps`;
    - `src/routes/`: `admin` (bots), `context`;
    - `src/server.ts`, `src/index.ts`.
  - Tests:
    - new: `test/phase2.test.ts`, `rumorFilter.test.ts`, `personas.test.ts`, `scripted.test.ts`;
    - modified: `test/support/fakeChain.ts`, `test/api.test.ts` (one config line, see §6).
- **apps/web:**
  - New: `src/components/SharkPanel.tsx`, `Offers.tsx`, `EventsBar.tsx`.
  - Modified: `src/pages/Play.tsx`, `src/components/Leaderboard.tsx`, `src/lib/api.ts`,
    `src/lib/stream.ts`.
- **Root:**
  - New: `supabase/migrations/20261204180000_shark_and_events.sql`, `docs/reports/phase-2.md`.
  - Modified: `.env.example`, `README.md`, `docs/evidence.md`.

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
packages/core test: ℹ tests 48
packages/core test: ℹ suites 0
packages/core test: ℹ pass 48
packages/core test: ℹ fail 0
packages/core test: ℹ cancelled 0
packages/core test: ℹ skipped 0
packages/core test: ℹ todo 0
packages/hedera test: ℹ tests 14
packages/hedera test: ℹ suites 0
packages/hedera test: ℹ pass 14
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
apps/server test: ℹ tests 65
apps/server test: ℹ suites 0
apps/server test: ℹ pass 65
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
packages/hedera typecheck: Done
packages/core typecheck: Done
packages/ens typecheck: Done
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
✓ 28 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.39 kB │ gzip:  0.26 kB
dist/assets/index-Cfii_hVJ.css   18.64 kB │ gzip:  4.35 kB
dist/assets/index-D0v2yxqB.js   243.57 kB │ gzip: 75.22 kB

✓ built in 207ms
```

### Server boot smoke test

This was an ad-hoc script and was not committed. It:

1. Started a disposable PGlite Postgres.
2. Started `src/index.ts` (with its background loops) with no Hedera settings.
3. Ran migrations with the real runner, restarted the server, and called the endpoints.

```
boot with pending migrations -> exit 1: [db] pending migration 20261203220000_private_schema.sql; pending migration 20261204100000_core_loop.sql; pending migration 20261204180000_shark_and_events.sql. Run `pnpm db:migrate`.
migrate -> applied 20261203220000_private_schema.sql, 20261204100000_core_loop.sql, 20261204180000_shark_and_events.sql
GET /api/health -> {"ok":true,"db":"up","chain":"not-configured"}
GET /api/state -> chain.configured=false me=null shark=null events={"topicId":null,"topicUrl":null,"snapshot":null,"crash":null}
POST /api/join -> 503 {"error":"chain_unavailable","message":"Joining is unavailable: Hedera is not configured on this server."}
POST /api/admin/bots -> 503 {"error":"chain_unavailable","message":"Joining is unavailable: Hedera is not configured on this server."}
POST /api/admin/round/start -> 200 {"round":{"id":"1","status":"live","startMs":"1796434058212","endMs":"1796434178212","roundSeconds":120}}
GET /api/state -> round live; snapshot commit prefix 40be7aba88 (3 hidden times)
GET /api/stream -> text/event-stream; charset=utf-8; first event 'state'
POST /api/admin/round/end -> 200 {"round":{"id":"1","status":"ended","startMs":"1796434058212","endMs":"1796434178212","roundSeconds":120}}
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
- no topic messages;
- no Hashscan links.

`docs/evidence.md` has a Phase 2 entry that says so. The integration tests use a fake Hedera
gateway, so they prove the server's logic only, not Hedera or Supabase connectivity.

## 5. Schema changes

New migration `supabase/migrations/20261204180000_shark_and_events.sql`. No earlier migration was
edited.

One step needs your attention: the migration **replaces the `ledger_kind_check` constraint** with
a wider one that adds `shark_fund` and `hcs_message`. AGENTS.md says every on-chain action goes in
the ledger, and the Phase 1 constraint had no kind for these two. The new check allows everything
the old one did; no row is touched.

```sql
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
```

## 6. Deviations

1. **Unverified assumptions (the phase gate).** The Phase 0 spikes and the Phase 1 testnet check
   are still not run. Phase 2 adds more parts that depend on them:
   - the Shark's dumps and offer acceptances are taxed like a player's sell (S1). Each records
     `taxMismatch` from its transaction record;
   - transfers with two system signers: SHARK pays and HOUSE co-signs (Shark trades), OPERATOR
     pays and HOUSE co-signs (funding), and SHARK pays with the player signing (offers) (S3);
   - HCS submits by HOUSE and SHARK (the topic's submit key from setup);
   - bot accounts (S6).
2. **Shark funding tops up rather than granting every round.** The owner did not pick an option,
   and this is the cheaper reading of "OPERATOR funds SHARK_START_HBAR". The first round still
   gets the full 200 HBAR and 20,000 DIAM.
3. **"Dump 5–8%" is read as price impact.** The Shark dumps until the price is a random 5–8%
   below the plan's start price, at most 10% of its DIAM per tick and at most 4 dump ticks.
4. **With PRP defaults the Shark alone cannot open a crash.** Per tick it may dump 10% of its
   DIAM; HOUSE receives 80% after tax, and the price falls K × that amount. Over the 60 s window,
   at most 4 dump ticks fit, moving the price about 7.8%, just under `CRASH_DROP_PCT = 8`. So a
   crash also needs other sellers. The defaults are unchanged; see the open questions.
5. **Crash detection fix (core).** The trailing max now includes the price in effect when the
   window opens, because a price holds until the next trade. Before, a dump after a quiet minute
   was measured only against points inside the window. One committed test assumed the old
   behavior; it was rewritten (see §7), and a new test covers the corrected case.
6. **The Phase 1 integration tests turn off Shark funding** (`SHARK_START_TOKENS=0`,
   `SHARK_START_HBAR=0`). Their scenarios assume zero circulating supply at round start. No
   assertion was removed.
7. **HOUSE pays for the game's HCS messages** (`round_start`, `snapshot_*`, `crash_*`). PRP §5
   names no payer for them, and HOUSE holds a submit key. The Shark's own messages are paid by
   SHARK.
8. **Every Shark decision is logged on HCS**, waits included (`shark_action` with
   `tool: "wait"`). Waits are hidden from the UI feed to keep it readable.
9. **How the Shark's balances are tracked:**
   - its HBAR is re-read every tick with a free consensus-node balance query, so it includes the
     fees it paid;
   - its DIAM is tracked from receipts.
10. **Bonus and offer defaults:**
    - Snapshot and survivor bonuses default to 5% of the round (PRP §13). They are configurable
      with `SNAPSHOT_BONUS_SECONDS` and `SURVIVOR_BONUS_SECONDS`.
    - The survivor bonus uses the balance at window close.
    - Scripted offers are for 25–50% of the target's DIAM, priced 10–25% above spot, with a 60 s
      TTL and at most 2 per plan. Candidates hold at least `MIN_HOLD`; people come before bots.
11. **Real exits:** in the last 30% of a round the Shark plans a real exit: it dumps and posts a
    rumor, with no offers and no buy-back.
12. **What waits for a later phase:**
    - the diamond bot's early M lock (Phase 3, locks);
    - the `round_end` HCS message with payouts (Phase 3). Phase 2 already does the rest at round
      end: reveals pending plans, expires offers, posts the snapshot reveal and records the
      Shark's result;
    - `SHARK_MODE=llm` (Phase 4). It is accepted now, logs a warning and runs scripted.
13. **Rounds now end on the 1 s game clock** instead of a timer.
14. **New settings:** `BOT_TICK_SECONDS` (15). Bots act with a 35% chance per tick.

## 7. Search receipts

Lines removed from committed test files:

```
$ git diff -U0 -- '*.test.ts' | rg -n '^-[^-]'; echo "exit $?"
6:-const GAME = parseGameConfig({});
14:-  const history = [{ atMs: 0, price: 1_000_000n }];
exit 0
```

Both are explained in §6:

- `parseGameConfig({})` in `api.test.ts` became a config with Shark funding off.
- The single-point history in the survivor test became a two-point one. Its two assertions are
  unchanged. Under the corrected step-function rule, the old single-point case is a crash, so it
  moved to the new test, `the price in effect when the window opens counts`, which asserts
  exactly that.

Secret scan of the repo (`node_modules`, `dist` and the lockfile excluded), run before this report
existed:

```
$ rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' --glob '!node_modules' --glob '!**/dist/**' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .; echo \"exit $?\"
./docs/reports/phase-0.md:461:  `rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .`
./docs/reports/phase-1.md:466:$ rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' --glob '!node_modules' --glob '!**/dist/**' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .; echo \"exit $?\"
./docs/reports/phase-1.md:467:./docs/reports/phase-0.md:461:  `rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .`
./docs/reports/phase-1.md:468:./apps/server/test/db.test.ts:41:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
./docs/reports/phase-1.md:469:./apps/server/test/config.test.ts:9:const SESSION_POOLER = `postgresql://postgres.abcdefghijklmnop:${ENCODED}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
./docs/reports/phase-1.md:470:./apps/server/test/config.test.ts:50:    DATABASE_URL: `postgresql://postgres:${ENCODED}@127.0.0.1:5433/sb_test`,
./docs/reports/phase-1.md:471:./apps/server/test/support/db.ts:22:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
./apps/server/test/config.test.ts:9:const SESSION_POOLER = `postgresql://postgres.abcdefghijklmnop:${ENCODED}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
./apps/server/test/config.test.ts:50:    DATABASE_URL: `postgresql://postgres:${ENCODED}@127.0.0.1:5433/sb_test`,
./apps/server/test/support/db.ts:22:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
./apps/server/test/db.test.ts:41:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
exit 0
```

Every match is a fixture or the pattern of an earlier scan, not a secret:

- the Phase 0 and Phase 1 reports quote their own scans;
- `config.test.ts` has fake test URLs;
- `postgres:postgres@127.0.0.1` is the disposable PGlite database the tests start.

The web bundle contains no core runtime code (`web → core` is types only):

```
$ rg -c 'curveArea|maxUnitsForBudget|noble|checkCrash' apps/web/dist/assets/*.js; echo "exit $?"
exit 1
```

## 8. Risks, open questions, next steps

**To unblock testnet evidence**, fill `.env.local` locally (never in chat). Then run, in order:

1. `pnpm run setup`
2. `pnpm db:migrate`, `pnpm db:check`
3. `pnpm spike:s1` … `s6`
4. `pnpm check:core-loop`

After that, start a round, add bots and watch the Shark (README steps 6–8).

**Risks:**

- **Nothing has run on testnet yet.** Phase 2 adds four new signing shapes (funding, Shark
  trades, offer acceptance, HCS submits) on top of Phase 1's untested ones.
- **Crash tuning:** see deviation 4.
- **Testnet HBAR:**
  - the first round's Shark funding is 200 HBAR, and each bot costs 20 HBAR;
  - every HCS message costs a small fee (dozens per round), paid by HOUSE or SHARK.
- **One trade at a time:** people, bots and the Shark share one trade queue, at a few seconds
  per trade on testnet. Bots back off while it is busy.
- **One server instance assumed:** the queue, timers, rate limits and the Shark's state live in
  memory.

**Open questions for the owner:**

1. **For demo rounds, lower `CRASH_DROP_PCT` to 6, or `SHARK_TICK_SECONDS` to 10?** Either lets
   the Shark cause a crash on its own. I recommend `CRASH_DROP_PCT=6`.
2. Is topping up the Shark at round start (rather than a fresh grant) right?
3. Carried over:
   - Does the ENS prize require ENSv2?
   - Should OPERATOR fund players and bots?
   - Should a sell be refused if the price moved since the preview?

**Next phase (Phase 3, only after "go"):**

- locks: a freeze plus a scheduled unfreeze (VERIFY S2);
- tips for loyal holders, built on the committed plans;
- round end: payout batches (S6), fee waiver and restore (S4), the cash-out window, and the
  `round_end` HCS message;
- the Verify page.

S2, S4 and S6 should be proven on testnet before Phase 3.
