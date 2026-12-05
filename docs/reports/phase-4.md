# Phase 4 report: ENS, the LLM Shark and deployment

**Status: built and tested locally. Testnet, Sepolia writes, live LLM calls, the deployment and the
deployed round are all BLOCKED (no credentials or accounts here).** One live check ran: S5's read
path on Sepolia passed at block 12276771. Phase 4 builds on everything still unverified on testnet;
section 6 lists what depends on what.

## 1. Summary

What works now:

- **ENS names and records (PRP §7):**
  - **Names:** `<handle>.<parent>` for every player and bot, and `shark.<parent>` for the Shark,
    derived from `ENS_PARENT_NAME`.
  - **At join:** the profile records are queued as a database row, so the join never waits for
    ENS. They are `description`, `url`, `com.sharkbluff.role` (`player` or `bot`) and
    `com.sharkbluff.hedera`.
  - **At round end:** once `round_end` is on HCS, every player of the round gets updated stats:
    best streak seconds, crashes survived, rounds played and top-3 finishes. The Shark gets total
    PnL in HBAR, rounds it beat the crowd, and rounds lost.
  - **The writer (`ens_jobs` and a 5 s worker):**
    - one resolver multicall per name, because pending batches for a name merge;
    - one transaction in flight at a time;
    - write-ahead, like the Hedera side: it simulates (a missing permission fails without gas),
      signs locally, stores the hash and the signed bytes, then broadcasts, and reads the outcome
      from the receipt;
    - the same bytes are rebroadcast after 90 s; after 10 min it gives up and queues the records
      again; 5 failed preparations fail a job.
  - **Subname model:** S5's ENSv2 model. Records live on the parent's resolver, keyed by
    DNS-encoded name, and resolve by wildcard through the Universal Resolver.
  - **`pnpm ens:setup`:** writes `shark.<parent>`'s base records and the ENSIP-26 records
    `agent-context` and `agent-endpoint[web]` (a draft standard) in one multicall, then reads them
    back.
  - **UI:** every value is read live with `viem` through Sepolia's Universal Resolver.
    - The `/shark` profile shows all of the Shark's records.
    - Players see their name, its status, a link to the last ENS update, and badges from their own
      records: top 3, crashes survived, best streak, rounds played.
    - Names come from the server's state, and nothing is hard-coded. The `viem` reader loads only
      when needed.
- **LLM Shark (PRP §6, `SHARK_MODE=llm`):**
  - **Each tick**, the provider gets:
    - a fixed system prompt;
    - six strict tools;
    - a compact JSON summary of public game facts plus the Shark's own inventory and active plan.
      It contains no snapshot times or salts, no plan salts and no player handles.
  - The model must call exactly one tool.
  - **Default:** Claude Opus 5.5 (`claude-opus-5-5`) through the official Anthropic SDK:
    - low effort for the 20 s tick;
    - automatic tool choice limited to one call, with strict schemas (Opus 5.5 rejects a forced tool
      choice);
    - server-side refusal fallback on (`fallbacks: "default"`);
    - the system prompt cached;
    - a 15 s timeout and no SDK retries: the next tick is the retry.
  - **`LLM_PROVIDER=openai`:** the same prompt and strict tools through the official OpenAI SDK.
    `LLM_MODEL` and `OPENAI_API_KEY` are required.
  - **Same rules as the scripted Shark:** every output goes through the same validation, limits and
    executor.
    - Invalid output becomes a wait; so do errors, timeouts and refusals, with the reason.
    - A dump or an offer needs an active plan, and a plan lasts until its horizon.
  - **Rumors:** the pattern filter first, then an LLM self-check that returns a structured verdict.
    A failed or unclear check drops the rumor.
  - **Keeping the plan secret:**
    - Model-written plan notes that fail the rumor filter are blanked before the commit.
    - The model's own reasons for waiting stay in the server log, because they could reveal the
      secret plan.
  - **Default mode** is still scripted (PRP §6).
  - **`pnpm check:llm`** is a live check: one decision and two rumor checks.
- **Deployment (PRP §8):**
  - `apps/server/Dockerfile`: Node 22.12 slim, a filtered frozen pnpm install, run with tsx as a
    non-root user on `0.0.0.0:8787`. `.dockerignore` keeps `.env*`, certificates and data out.
  - **Netlify:** the build writes `dist/_redirects`, which proxies `/api` to `API_ORIGIN`, so the
    session cookie stays first-party.
  - `DATABASE_CA_CERT` also accepts the certificate text itself, for hosts without secret files.
  - The README's new Deploy section covers Railway, Render, Fly and Netlify.
- **Verified locally:**
  - 180 tests, 0 failures. New: 15 server (9 LLM, 6 ENS), 1 config, 4 core, 2 ENS package and 2 web.
  - Typecheck exit 0; build exit 0. The main bundle is 269 KB; the ENS reader is a 312 KB chunk
    loaded on demand.
  - A boot smoke test of the real entry point.
  - The Docker image's install and boot steps, reproduced in a scratch copy.
  - The live Sepolia read (S5 part A).
- **BLOCKED:**
  - Hedera testnet;
  - Sepolia writes;
  - live LLM calls;
  - Netlify and Railway, Render or Fly;
  - the full round on the deployed stack.

## 2. Files changed

- **packages/core:**
  - New: `src/ens.ts` (record keys, profile, stat and ENSIP-26 builders), `test/ens.test.ts`.
  - Modified: `src/types.ts` (`EnsInfo` statuses, `MeState.ensTxUrl`, `SharkInfo.ensName`, `GameState.ens`), `src/index.ts`.
- **packages/ens:**
  - Modified: `src/records.ts` (`encodeRecordsCall`, `signRecordsTx`, `broadcastTx`, `txStatus`), `src/index.ts` (re-exports `Address` and `Hex`).
  - New: `test/records.test.ts`.
- **apps/server:**
  - New:
    - `src/shark/brain.ts`;
    - `src/shark/llm/`: `prompt.ts`, `anthropic.ts`, `openai.ts`, `index.ts`;
    - `src/chain/ensJobs.ts` (the queue worker and the Sepolia writer);
    - `src/db/repos/ensJobs.ts`;
    - `Dockerfile`;
    - `test/llm.test.ts`, `test/ens.test.ts`.
  - Modified:
    - `src/config.ts`: LLM settings, ENS write settings, PEM-text CA certificate;
    - `src/shark/service.ts`: the LLM path, the self-check, note filtering, the Shark's ENS name;
    - `src/game/join.ts` (ready hook), `src/game/settlement.ts` (results hook), `src/game/state.ts`;
    - `src/server.ts`, `src/index.ts`, `package.json` (two SDKs, exports);
    - `test/config.test.ts`: 1 test added.
- **apps/web:**
  - New:
    - `src/lib/ens.ts`, `src/lib/ensClient.ts`, `src/lib/badges.ts`;
    - `src/components/EnsBadges.tsx`, `src/pages/SharkProfile.tsx`;
    - `scripts/netlify-redirects.mjs`;
    - `test/badges.test.ts`.
  - Modified:
    - `src/App.tsx` (`/shark`), `src/pages/Play.tsx`, `src/components/SharkPanel.tsx`;
    - `netlify.toml`, `package.json` (`viem`), `tsconfig.test.json`.
- **Root:**
  - New: `supabase/migrations/20261205120000_ens_jobs.sql`, `scripts/ens-setup.ts`, `scripts/check-llm.ts`, `.dockerignore`, `docs/reports/phase-4.md`.
  - Modified: `package.json` (`ens:setup`, `check:llm`), `scripts/e2e-testnet.ts` (LLM brain, ENS writes and their checks), `pnpm-lock.yaml`, `.env.example`, `README.md`, `docs/evidence.md`.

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
packages/core test: ℹ tests 56
packages/core test: ℹ suites 0
packages/core test: ℹ pass 56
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
packages/ens test: ℹ tests 5
packages/ens test: ℹ suites 0
packages/ens test: ℹ pass 5
packages/ens test: ℹ fail 0
packages/ens test: ℹ cancelled 0
packages/ens test: ℹ skipped 0
packages/ens test: ℹ todo 0
apps/web test: ℹ tests 5
apps/web test: ℹ suites 0
apps/web test: ℹ pass 5
apps/web test: ℹ fail 0
apps/web test: ℹ cancelled 0
apps/web test: ℹ skipped 0
apps/web test: ℹ todo 0
apps/server test: ℹ tests 93
apps/server test: ℹ suites 0
apps/server test: ℹ pass 93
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
apps/web typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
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
[plugin rolldown:vite-resolve] Module "node:worker_threads" has been externalized for browser compatibility, imported by "/Users/yousonghou/Desktop/SharkBluff/node_modules/.pnpm/ox@0.14.67_typescript@7.0.2_zod@4.6.7/node_modules/ox/_esm/tempo/internal/virtualMasterPool.js". See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.
✓ 1391 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                      0.39 kB │ gzip:   0.27 kB
dist/assets/index-DsSzZBYj.css      20.68 kB │ gzip:   4.68 kB
dist/assets/secp256k1-Bcm3F0tD.js    0.05 kB │ gzip:   0.07 kB
dist/assets/ccip-BzkTByfD.js         4.40 kB │ gzip:   1.94 kB
dist/assets/index-CFvZGM3q.js      268.91 kB │ gzip:  82.58 kB
dist/assets/ensClient-umW3UDq9.js  312.17 kB │ gzip: 112.56 kB

✓ built in 516ms
```

The `node:worker_threads` notice comes from `ox`, a `viem` dependency, through viem's chain
definitions. Vite externalizes it for the browser, and the ENS reads don't use it.

### Server boot smoke test

This was an ad-hoc script and was not committed. It:

1. Started a disposable PGlite Postgres.
2. Started `src/index.ts` with no Hedera, ENS-write or LLM settings.
3. Ran the migrations with the real runner, restarted the server, and called the endpoints.

```
boot with pending migrations -> exit 1: [db] pending migration 20261203220000_private_schema.sql; pending migration 20261204100000_core_loop.sql; pending migration 20261204180000_shark_and_events.sql; pending migration 20261204230000_locks_and_round_end.sql; pending migration 20261205120000_ens_jobs.sql. Run `pnpm db:migrate`.
migrate -> applied 20261203220000_private_schema.sql, 20261204100000_core_loop.sql, 20261204180000_shark_and_events.sql, 20261204230000_locks_and_round_end.sql, 20261205120000_ens_jobs.sql
GET /api/health -> {"ok":true,"db":"up","chain":"not-configured"}
GET /api/state -> chain.configured=false me=null shark=null ens={"parent":"sharkbluff.eth","writes":false} events={"topicId":null,"topicUrl":null,"snapshot":null,"crash":null}
POST /api/join -> 503 {"error":"chain_unavailable","message":"Joining is unavailable: Hedera is not configured on this server."}
POST /api/lock (no session) -> 401 {"error":"not_joined","message":"Join with a handle first."}
POST /api/admin/round/start -> 200 {"round":{"id":"1","status":"live","startMs":"1796485333098","endMs":"1796485453098","roundSeconds":120,"cashoutEndsMs":null,"result":null}}
GET /api/state -> round live; rules.lockTiers [{"tier":"S","durationMs":6000,"multiplier":"1.5"},{"tier":"M","durationMs":18000,"multiplier":"2"},{"tier":"L","durationMs":36000,"multiplier":"3"}]; market.taxWaived=false
GET /api/rounds/1/verify -> 200; snapshot commit prefix 1f4ef9bf00; reveal=null; payouts 0
GET /api/stream -> text/event-stream; charset=utf-8; first event 'state'
POST /api/admin/round/end -> 200 {"round":{"id":"1","status":"ended","startMs":"1796485333098","endMs":"1796485333154","roundSeconds":120,"cashoutEndsMs":null,"result":null}}
GET /api/state -> round ended; result {"potDiam":"0","payoutHash":"759ba9b9cb734871bcca51075bc5228b6febf0e63aa2824737cfd8216955f9ff","winners":0,"paid":0,"payoutsDone":true,"sharkPnlHbar":null}
GET /api/rounds/999/verify -> 404 {"error":"no_round","message":"Round not found."}
server stopped -> exit 0
```

### The Docker image's steps, reproduced (no Docker daemon here)

The Docker daemon is not running on this machine (`docker version`, verbatim):

```
 Version:           19.03.8
Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?
```

So I reproduced the image's steps in a scratch directory with the same files.

First, the manifests and lockfile, then the image's install command (`--offline` from the local
store). The output without its progress lines:

```
Scope: 4 of 5 workspace projects
Lockfile is up to date, resolution step is skipped
.                                        | +184 ++++++++++++++++++
╭ Warning ─────────────────────────────────────────────────────────────────────╮
│                                                                              │
│   Ignored build scripts: protobufjs@7.6.6.                                   │
│   Run "pnpm approve-builds" to pick which dependencies should be allowed     │
│   to run scripts.                                                            │
│                                                                              │
╰──────────────────────────────────────────────────────────────────────────────╯
Done in 10s using pnpm v10.33.4
install exit 0
```

Then the sources and migrations, and the image's `CMD` from `apps/server` with only the image's
environment:

```
[config] DATABASE_URL is required (Supabase Postgres, or a local Postgres with DATABASE_SSL=disable)
boot exit 1
```

The server loads every module and stops at config validation, as it should without
`DATABASE_URL`. pnpm's warning is about `protobufjs`'s install script (a dependency of the
Hedera SDK). The repo's own install skips it the same way, and every test passes.

### `pnpm spike:s5`

Exit 2. The read path is live and passed; the write path is BLOCKED.

```
> shark-bluff@ spike:s5 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s5-ens-subname.ts

=== S5: ENS subname + text record on Sepolia (PRP §7)
  Sepolia via viem's default public RPC; Universal Resolver 0xeeeeeeee14d718c2b47d9923deab1335e144eeee
  PASS  live read: ur.integration-tests.eth resolves through the Sepolia Universal Resolver (got 0x2222222222222222222222222222222222222222 at block 12276771)
--- S5 transaction IDs (0):
=== S5 RESULT: BLOCKED (write path needs SEPOLIA_RPC_URL, ENS_PARENT_NAME, ENS_OWNER_PRIVATE_KEY in .env.local (read path checked above))
 ELIFECYCLE  Command failed with exit code 2.
```

### `pnpm ens:setup`

Exit 2.

```
> shark-bluff@ ens:setup /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/ens-setup.ts

=== ENS: shark.<parent> with its base and agent records on Sepolia (PRP §7)
--- ENS transaction IDs (0):
=== ENS RESULT: BLOCKED (needs SEPOLIA_RPC_URL, ENS_PARENT_NAME, ENS_OWNER_PRIVATE_KEY, SHARK_ID, HCS_TOPIC_ID in .env.local (SHARK_ID and HCS_TOPIC_ID come from `pnpm run setup`))
 ELIFECYCLE  Command failed with exit code 2.
```

### `pnpm check:llm`

Exit 2. No Anthropic credentials on this machine (checked without printing any value):

```
ANTHROPIC_API_KEY: unset
ANTHROPIC_AUTH_TOKEN: unset
ant not found
exit 1
```

```
> shark-bluff@ check:llm /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/check-llm.ts

=== LLM: the Shark decides with the configured LLM (PRP §6)
--- LLM transaction IDs (0):
=== LLM RESULT: BLOCKED (ANTHROPIC_API_KEY is not set in .env.local or the environment)
 ELIFECYCLE  Command failed with exit code 2.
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

### ENS writer error scrubbing (ad-hoc)

The ENS writer was pointed at an unreachable RPC URL containing a fake key. Its errors leave the
class as one short line, without the URL:

```
prepare -> "HTTP request failed." no key
status -> "HTTP request failed." no key
```

## 4. Testnet evidence

- **Hedera:** none. No transaction was submitted.
- **Sepolia:** no transaction. The S5 read check passed live at block 12276771 through the Sepolia
  Universal Resolver (`0xeeeeeeee14d718c2b47d9923deab1335e144eeee`). That is the same path the UI's
  ENS reads use.
- **LLM:** no call was made.
- **Deployment:** none.
- `docs/evidence.md` has a Phase 4 entry that says so.

## 5. Schema changes

New migration `supabase/migrations/20261205120000_ens_jobs.sql`. No earlier migration was edited,
and no constraint was replaced this time.

```sql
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
```

## 6. Deviations

1. **ENS model (VERIFY S5):** PRP §7's ENSv1 calls (`NameWrapper.setSubnodeRecord`) don't apply,
   because Sepolia runs ENSv2 (Phase 0, §6.3).
   - Names follow the S5 model: the parent's resolver, DNS-encoded names, wildcard resolution.
   - The write path is unproven. If the parent owner lacks `ROLE_SET_TEXT`, every simulation fails
     (no gas spent) and names stay pending until you pick another ENSv2 model.
   - Whether the prize requires ENSv2 is still open.
2. **ENS transaction hashes go in `ens_jobs`**, the table PRP §10 defines for them, not in the
   Hedera `ledger`. Each row keeps its hash and the signed bytes.
3. **Who writes which records:**
   - `pnpm ens:setup` writes the Shark's base and ENSIP-26 records (PRP §7: "created at setup");
   - the server writes the Shark's stats;
   - players' profiles are queued at join, and their stats at each round end.
4. **ENSIP-26:** it is a draft. The Shark gets `agent-context` and `agent-endpoint[web]`, the keys
   the spec defines (PRP §7 "optional").
5. **How stats are defined:**
   - `rounds_played` counts the rounds where the player held DIAM (a streak row);
   - `top3_finishes` counts settled rounds where the player ranked 1–3 by final points with
     points above 0 (ties share a rank);
   - the best streak is the maximum across rounds, and crashes survived are summed.
6. **LLM request choices** (following Anthropic's current API guidance):
   - Claude Opus 5.5 by default, at low effort to fit the 20 s tick;
   - automatic tool choice, at most one call, strict schemas (Opus 5.5 rejects a forced tool
     choice);
   - server-side refusal fallback on;
   - no default OpenAI model: `LLM_MODEL` is required for OpenAI rather than guessed.
7. **The LLM self-check applies to model-written rumors only.** The scripted rumors are fixed
   fiction and still pass the pattern filter.
8. **Plan secrecy in LLM mode:**
   - the model's reasons for waiting are not posted (HCS records "the Shark waits");
   - offer candidates go to the model without handles;
   - model-written plan notes that fail the rumor filter are blanked before the commit.
9. **Not deployed:** there are no Netlify or Railway/Render/Fly accounts here, and the Docker
   daemon isn't running. Instead, the image's install and boot steps were reproduced (§3). So the
   PRP's "one full fast round on the deployed stack" is BLOCKED.
10. **Scripts and settings beyond the PRP:** `pnpm check:llm` (the live LLM check),
    `LLM_TIMEOUT_SECONDS` (default 15) and `API_ORIGIN` (Netlify build only).
11. **RPC URL safety:**
    - the server's Sepolia RPC URL can carry an API key, so the writer's errors are scrubbed (§3);
    - the browser uses a separate `VITE_SEPOLIA_RPC_URL`, a public endpoint by default.
12. **New dependencies, pinned exactly:**
    - `@anthropic-ai/sdk` 1.12.0 (released 2026-11-20) and `openai` 7.61.0 (2026-11-19), both
      about two weeks old by choice;
    - `viem` 2.58.8 in the web app, the version `packages/ens` already uses.
13. **Left for Phase 5** (PRP §11): the README's Hedera feature map, the prize mapping and the demo
    script.

## 7. Search receipts

Lines removed from committed test files (none):

```
$ git diff -U0 -- '*.test.ts' | grep -n '^-[^-]'; echo "exit $?"
exit 1
```

Tables before adding `ens_jobs`:

```
$ rg -n 'create table' supabase/migrations; echo "exit $?"
supabase/migrations/20261204230000_locks_and_round_end.sql:28:create table sharkbluff.payouts (
supabase/migrations/20261205120000_ens_jobs.sql:7:create table sharkbluff.ens_jobs (
supabase/migrations/20261204180000_shark_and_events.sql:12:create table sharkbluff.hcs (
supabase/migrations/20261204180000_shark_and_events.sql:25:create table sharkbluff.crashes (
supabase/migrations/20261204180000_shark_and_events.sql:42:create table sharkbluff.shark_plans (
supabase/migrations/20261204180000_shark_and_events.sql:57:create table sharkbluff.offers (
supabase/migrations/20261204180000_shark_and_events.sql:76:create table sharkbluff.shark_rounds (
supabase/migrations/20261204100000_core_loop.sql:5:create table sharkbluff.players (
supabase/migrations/20261204100000_core_loop.sql:28:create table sharkbluff.rounds (
supabase/migrations/20261204100000_core_loop.sql:43:create table sharkbluff.positions (
supabase/migrations/20261204100000_core_loop.sql:57:create table sharkbluff.streaks (
supabase/migrations/20261204100000_core_loop.sql:74:create table sharkbluff.chain_ops (
supabase/migrations/20261204100000_core_loop.sql:91:create table sharkbluff.ledger (
exit 0
```

None fits ENS writes:

- `chain_ops` and `ledger` hold Hedera operations and their transaction IDs.
- `ens_jobs` is the table PRP §10 lists for this.

Secret scan. This time it also covers Anthropic (`sk-ant-`) and OpenAI (`sk-proj-`) keys and
32-byte hex values (EVM private keys). `docs/reports` is excluded; the earlier reports only quote
earlier scans, and their match counts follow:

```
$ rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' --glob '!node_modules' --glob '!**/dist/**' --glob '!docs/reports/**' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' -e 'sk-ant-[A-Za-z0-9_-]{8,}' -e 'sk-proj-[A-Za-z0-9_-]{8,}' -e '0x[0-9a-fA-F]{64}' .; echo "exit $?"
./apps/server/test/config.test.ts:9:const SESSION_POOLER = `postgresql://postgres.abcdefghijklmnop:${ENCODED}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
./apps/server/test/config.test.ts:50:    DATABASE_URL: `postgresql://postgres:${ENCODED}@127.0.0.1:5433/sb_test`,
./apps/server/test/db.test.ts:41:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
./apps/server/test/llm.test.ts:97:  const base = { DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres', DATABASE_SSL: 'disable' };
./apps/server/test/support/db.ts:22:      DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
exit 0
$ rg -c -i <the same patterns> docs/reports; echo "exit $?"
docs/reports/phase-2.md:12
docs/reports/phase-3.md:6
docs/reports/phase-1.md:6
docs/reports/phase-0.md:1
exit 0
```

All five hits outside `docs/reports` are fake database URLs in test fixtures. The new one,
`llm.test.ts:97`, is a local URL that is only parsed, never connected to.

The web bundle contains no core runtime code (`web → core` is types only):

```
$ rg -c 'curveArea|maxUnitsForBudget|noble|checkCrash|drawSnapshotTimes|clampDumpUnits|splitPot|playerStatRecords|sharkAgentRecords' apps/web/dist/assets/*.js; echo "exit $?"
exit 1
```

## 8. Risks, open questions, next steps

**Time:** PRP §0 puts the submission deadline at Sun Dec 6, 2026, 17:00 UTC, and asks to be
submittable by Saturday night. Today is Saturday.
- Nothing has run on testnet, Sepolia, a live LLM or a deployment yet.
- Those runs need your credentials and accounts, and they are now the critical path.

**To unblock**, fill `.env.local` locally (never in chat):

- **Hedera and database:** `OPERATOR_ID`, `OPERATOR_KEY`, `DATABASE_URL`, `DATABASE_CA_CERT`;
- **ENS:** `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME`, `ENS_OWNER_PRIVATE_KEY`, with Sepolia ETH;
- **LLM mode:** `ANTHROPIC_API_KEY`.

Then, in order:

1. `pnpm run setup`
2. `pnpm db:migrate`, `pnpm db:check`
3. `pnpm spike:s1` … `s6`
4. `pnpm ens:setup`
5. `pnpm check:core-loop`
6. `pnpm e2e`
7. `pnpm check:llm` (for LLM mode)

I can run them; none of them prints a key.

To deploy, create the Netlify site and a Railway, Render or Fly service (README, Deploy), then run
`pnpm e2e` against the deployed configuration.

**Risks:**

- **The ENSv2 write permission (S5):** if it is missing, no names are written; the fix is your
  call (PermissionedResolver or UserRegistry subnames).
- **Sepolia gas:** one transaction per player and bot at join, and again at each round end. With 8
  bots that is about 10 transactions per round.
- **LLM cost and latency** (rough estimate from list prices, $4 / $20 per million tokens):
  - about 2,000 input and up to about 1,000 output tokens per decision;
  - that is about 2–3 cents per decision, a few dollars per hour of rounds at one decision every
    20 s;
  - latency is unmeasured; `pnpm check:llm` reports it.
- **Netlify's proxy may drop the SSE stream now and then.** The page reconnects and gets the full
  state again.
- **One server instance assumed:** the trade queue, timers, tips, the Shark's state and the ENS
  worker live in memory.

**Open questions for the owner:**

1. **ENS:** run `pnpm spike:s5` once the ENS settings exist. If it reverts, which ENSv2 subname model
   do you want?
2. Should bots get ENS names and records (Sepolia gas each round)? The PRP lists the role `bot`, so
   currently they do.
3. For the demo, scripted Shark (predictable) or LLM Shark?
4. Carried over:
   - bots in the pot (`PAYOUT_TO_BOTS`);
   - `CRASH_DROP_PCT=6` for demo rounds;
   - Shark top-up;
   - whether the ENS prize requires ENSv2;
   - OPERATOR funding players;
   - refusing a sell after a price move.

**Next phase (Phase 5, only after "go"):**

- the README: setup, architecture, a Hedera feature map with real tx IDs, ENS names and the prize
  mapping;
- the demo video script and submission checklist (PRP §14);
- a feature freeze.

The testnet, Sepolia and deployment runs above should come first, since the feature map needs
their transaction IDs.
