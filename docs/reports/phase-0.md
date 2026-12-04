# Phase 0 report: scaffold and spikes

**Status: not ready for acceptance.** The scaffold, setup script, six spikes and the database
layer are built and tested locally. Every testnet spike is **BLOCKED** because no credentials
are configured. Phase 0 is accepted only when each spike shows PASS or a documented fallback
(PRP §11), which needs the owner's `.env.local` (section 8).

## 1. Summary

What works now:

- **Database switch (owner-authorized):** `PRP-shark-bluff.md` and `AGENTS.md` now specify
  Supabase Postgres instead of SQLite.
- **Workspace (PRP §8 layout):**
  - `packages/core`: integer units. Its `src` typechecks without Node types, which enforces
    "core is pure".
  - `packages/hedera`: transaction builders and a submit helper that never throws on a Hedera
    status.
  - `packages/ens`: viem helpers for ENSv2 on Sepolia.
  - `apps/server`: Fastify health route, zod config, `pg` pool and migration runner.
  - `apps/web`: Vite + React + Tailwind shell.
  - `scripts/`: `setup.ts`, spikes S1–S6, `db-migrate.ts` and `db-check.ts`.
  - `supabase/migrations/`: the first migration.
- **Local verification:**
  - 37 tests, 0 failures. That includes 8 database tests run against a real PostgreSQL engine
    (PGlite) through the real `pg` driver.
  - Typecheck exit 0; web build exit 0.
- **S5 read path PASS, live on Sepolia:** `ur.integration-tests.eth` resolves to
  `0x2222…2222` through the ENSv2 Universal Resolver.
- **BLOCKED:**
  - `pnpm run setup`, S1, S2, S3, S4 and S6: no `OPERATOR_ID` / `OPERATOR_KEY`.
  - S5 write path: no Sepolia ENS settings.
  - `db:migrate` / `db:check`: no `DATABASE_URL`.
  - None of these runs created `.env.local` or submitted anything.

## 2. Files changed

- **Modified (owner-authorized):** `PRP-shark-bluff.md`, `AGENTS.md`.
- **Root:** `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`,
  `tsconfig.base.json`, `tsconfig.json`, `.gitignore`, `.env.example` (placeholders only),
  `README.md`.
- **packages/core:**
  - `package.json`, `tsconfig.json`, `tsconfig.test.json`
  - `src/index.ts`, `src/units.ts`
  - `test/units.test.ts`
- **packages/hedera:**
  - `package.json`, `tsconfig.json`
  - `src/{accounts,client,freeze,hcs,index,keys,links,mirror,token,transfers,tx}.ts`
  - `test/offline.test.ts`
- **packages/ens:**
  - `package.json`, `tsconfig.json`
  - `src/{client,index,names,read,records}.ts`
  - `test/names.test.ts`
- **apps/server:**
  - `package.json`, `tsconfig.json`
  - `src/{app,config,index}.ts`, `src/db/{index,migrate,pool}.ts`
  - `test/{config,db}.test.ts`
- **apps/web:**
  - `package.json`, `tsconfig.json`, `index.html`, `vite.config.ts`, `netlify.toml`
  - `src/{App.tsx,main.tsx,index.css}`
- **scripts:**
  - `setup.ts`, `db-migrate.ts`, `db-check.ts`
  - `lib/{env,env.test,hedera-env,db-env}.ts`
  - `spikes/{harness,fixtures}.ts`
  - `spikes/{s1-fee-exemption,s2-freeze-schedule,s3-atomic-swap,s4-fee-schedule,s5-ens-subname,s6-limits-and-accounts}.ts`
- **supabase:** `migrations/20261203220000_private_schema.sql`.
- **docs:** `docs/reports/phase-0.md`, `docs/evidence.md`.

## 3. Commands run (actual output, verbatim)

The `... exit code: N` lines were appended by the capture shell (`echo $?`); everything else
is the commands' own output.

### `pnpm test`

```
> shark-bluff@ test /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present test && tsx --test scripts/lib/*.test.ts

Scope: 5 of 6 workspace projects
apps/server test$ tsx --test test/*.test.ts
packages/core test$ tsx --test test/*.test.ts
packages/ens test$ tsx --test test/*.test.ts
packages/hedera test$ tsx --test test/*.test.ts
packages/core test: ✔ hbarToTinybars parses decimal HBAR exactly (52.648258ms)
packages/core test: ✔ diamToUnits parses the PRP supply (10,000,000.00 DIAM) exactly (0.300364ms)
packages/core test: ✔ parseUnits stays exact beyond 2^53 (int64 max) (0.219841ms)
packages/core test: ✔ parseUnits rejects malformed, negative and over-precise input (0.878063ms)
packages/core test: ✔ formatUnits renders integers without floats or trailing zeros (0.464049ms)
packages/core test: ✔ parse and format round-trip (0.516538ms)
packages/core test: ℹ tests 6
packages/core test: ℹ suites 0
packages/core test: ℹ pass 6
packages/core test: ℹ fail 0
packages/core test: ℹ cancelled 0
packages/core test: ℹ skipped 0
packages/core test: ℹ todo 0
packages/core test: ℹ duration_ms 807.264149
packages/core test: Done
apps/server test: ✔ Supabase session pooler URL with a CA certificate: verify-full TLS, decoded credentials (5.222094ms)
apps/server test: ✔ connection modes are detected from host and port (0.300519ms)
apps/server test: ✔ Supabase without a CA certificate is refused (0.936641ms)
apps/server test: ✔ TLS can only be disabled for a local database (0.491157ms)
apps/server test: ✔ TLS options in the URL are refused (pg would let them override ours) (0.299126ms)
apps/server test: ✔ malformed or missing DATABASE_URL is refused without echoing it (2.219342ms)
apps/server test: ✔ an unreadable or non-PEM CA file is refused (0.748745ms)
packages/hedera test: ✔ exit tax: 20% fractional fee to POT with netOfTransfers=false (Inclusive) (6.137825ms)
packages/hedera test: ✔ fallback 1 adds a 1-unit fixed fee to HOUSE and exempts all collectors (4.282114ms)
packages/hedera test: ✔ DIAM token create keeps the PRP §4.1 parameters through serialization (66.943843ms)
packages/hedera test: ✔ atomic swap: one transaction carries the HBAR leg and the token leg (32.904596ms)
packages/hedera test: ✔ transfer legs must net to zero (1.420523ms)
packages/hedera test: ✔ fanOut builds a balanced payout list (1.824967ms)
packages/hedera test: ✔ scheduled unfreeze waits for expiry at the lock end and is paid by HOUSE (17.03927ms)
packages/hedera test: ✔ account create: START_HBAR in tinybars and one auto-association slot (4.838195ms)
packages/hedera test: ✔ toMirrorTxId converts SDK transaction IDs to the mirror REST form (0.64151ms)
packages/hedera test: ✔ parsePrivateKey: DER round-trip, raw hex needs a type, errors never echo the key (8.465944ms)
packages/hedera test: ℹ tests 10
packages/hedera test: ℹ suites 0
packages/hedera test: ℹ pass 10
packages/hedera test: ℹ fail 0
packages/hedera test: ℹ cancelled 0
packages/hedera test: ℹ skipped 0
packages/hedera test: ℹ todo 0
packages/hedera test: ℹ duration_ms 4062.198893
packages/hedera test: Done
apps/server test: ✔ the repo has at least one well-formed migration (3909.940157ms)
apps/server test: ✔ pending migrations are reported before the first run (20.68842ms)
packages/ens test: ✔ dnsEncode produces length-prefixed labels after ENSIP-15 normalization (272.859255ms)
packages/ens test: ✔ normalizeName rejects names that fail ENS normalization (1.311292ms)
packages/ens test: ✔ encodeSetTexts emits one setText(bytes,string,string) call per record (5.186869ms)
apps/server test: ✔ migrations apply in version order and are recorded (49.686627ms)
apps/server test: ✔ a second run applies nothing (6.851243ms)
apps/server test: ✔ Data API roles have no access to the private schema (8.019661ms)
apps/server test: ✔ an applied migration that was edited is refused, and nothing changes (8.817166ms)
apps/server test: ✔ BIGINT values round-trip exactly as bigint (beyond 2^53) (3.906034ms)
packages/ens test: ℹ tests 3
packages/ens test: ℹ suites 0
packages/ens test: ℹ pass 3
packages/ens test: ℹ fail 0
packages/ens test: ℹ cancelled 0
packages/ens test: ℹ skipped 0
packages/ens test: ℹ todo 0
packages/ens test: ℹ duration_ms 5177.131266
apps/server test: ✔ bigint parameters are sent without precision loss (2.057008ms)
packages/ens test: Done
apps/server test: ℹ tests 15
apps/server test: ℹ suites 0
apps/server test: ℹ pass 15
apps/server test: ℹ fail 0
apps/server test: ℹ cancelled 0
apps/server test: ℹ skipped 0
apps/server test: ℹ todo 0
apps/server test: ℹ duration_ms 5389.381697
apps/server test: Done
✔ replaces keys in place, keeps other lines, appends new keys, mode 0600 (5.402973ms)
✔ creates the file when absent (1.103445ms)
✔ refuses values that would not survive dotenv parsing, without writing (2.267475ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 430.141582
pnpm test exit code: 0
```

What the database tests use:

- **The real code path:** the `apps/server` database tests (`db.test.ts`) run the real `pg`
  driver, pool factory and migration runner.
- **The database:** PGlite 0.6.1, PostgreSQL compiled to WASM, served over the Postgres wire
  protocol on 127.0.0.1. It is in-memory and disposable.
- **The Supabase roles:** the test creates the Supabase Data API roles and pre-grants `anon`
  access to the schema, so the migration's revokes are actually exercised.
- **What this does not prove:** it says nothing about Supabase connectivity. That check is
  `pnpm db:check`, which is BLOCKED below.
- **Why PGlite:** the local Docker daemon is not running (client 19.03.8), so neither a
  Postgres container nor `supabase start` was available.

`packages/hedera` tests build each transaction, serialize it and parse it back. They never
touch a network and are not testnet evidence.

### `pnpm typecheck`

```
> shark-bluff@ typecheck /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present typecheck && tsc --noEmit -p tsconfig.json

Scope: 5 of 6 workspace projects
apps/server typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck$ tsc --noEmit -p tsconfig.json
packages/core typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
packages/ens typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck: Done
packages/hedera typecheck$ tsc --noEmit -p tsconfig.json
packages/core typecheck: Done
apps/server typecheck: Done
packages/ens typecheck: Done
packages/hedera typecheck: Done
pnpm typecheck exit code: 0
```

### `pnpm build`

```
> shark-bluff@ build /Users/yousonghou/Desktop/SharkBluff
> pnpm --filter @shark-bluff/web build


> @shark-bluff/web@0.0.0 build /Users/yousonghou/Desktop/SharkBluff/apps/web
> vite build

vite v8.4.0 building client environment for production...
transforming...
✓ 16 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.39 kB │ gzip:  0.26 kB
dist/assets/index-B6carKyh.css    5.43 kB │ gzip:  1.83 kB
dist/assets/index-D1zwyB0u.js   219.62 kB │ gzip: 68.79 kB

✓ built in 176ms
pnpm build exit code: 0
```

### Server boot smoke test (`PORT=18787 npx tsx src/index.ts`, then curl)

```
$ curl -s http://127.0.0.1:18787/api/health
{"ok":true,"db":"not-configured"}
--- server log:
{"level":40,"time":1796355975875,"pid":91951,"hostname":"ysongh","msg":"DATABASE_URL not set: running without a database (Phase 0 scaffold only)"}
```

### `pnpm run setup`

```
> shark-bluff@ setup /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/setup.ts

BLOCKED: missing OPERATOR_ID, OPERATOR_KEY: fill OPERATOR_* in .env.local (see .env.example)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm spike:s1`

```
> shark-bluff@ spike:s1 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s1-fee-exemption.ts

=== S1: fee exemption (PRP §4.2)
--- S1 transaction IDs (0):
=== S1 RESULT: BLOCKED (missing OPERATOR_ID, OPERATOR_KEY, HOUSE_ID, HOUSE_KEY, POT_ID, POT_KEY, SHARK_ID, SHARK_KEY: fill OPERATOR_* in .env.local (see .env.example), then run `pnpm run setup`)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm spike:s2`

```
> shark-bluff@ spike:s2 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s2-freeze-schedule.ts

=== S2: freeze + scheduled unfreeze (PRP §4.5)
--- S2 transaction IDs (0):
=== S2 RESULT: BLOCKED (missing OPERATOR_ID, OPERATOR_KEY, HOUSE_ID, HOUSE_KEY, POT_ID, POT_KEY, SHARK_ID, SHARK_KEY: fill OPERATOR_* in .env.local (see .env.example), then run `pnpm run setup`)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm spike:s3`

```
> shark-bluff@ spike:s3 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s3-atomic-swap.ts

=== S3: atomic HBAR <-> token swap signed by two parties (PRP §4.1)
--- S3 transaction IDs (0):
=== S3 RESULT: BLOCKED (missing OPERATOR_ID, OPERATOR_KEY, HOUSE_ID, HOUSE_KEY, POT_ID, POT_KEY, SHARK_ID, SHARK_KEY: fill OPERATOR_* in .env.local (see .env.example), then run `pnpm run setup`)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm spike:s4`

```
> shark-bluff@ spike:s4 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s4-fee-schedule.ts

=== S4: clear and restore the fee schedule (PRP §4.9)
--- S4 transaction IDs (0):
=== S4 RESULT: BLOCKED (missing OPERATOR_ID, OPERATOR_KEY, HOUSE_ID, HOUSE_KEY, POT_ID, POT_KEY, SHARK_ID, SHARK_KEY: fill OPERATOR_* in .env.local (see .env.example), then run `pnpm run setup`)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm spike:s5`

```
> shark-bluff@ spike:s5 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s5-ens-subname.ts

=== S5: ENS subname + text record on Sepolia (PRP §7)
  Sepolia via viem's default public RPC; Universal Resolver 0xeeeeeeee14d718c2b47d9923deab1335e144eeee
  PASS  live read: ur.integration-tests.eth resolves through the Sepolia Universal Resolver (got 0x2222222222222222222222222222222222222222 at block 12267163)
--- S5 transaction IDs (0):
=== S5 RESULT: BLOCKED (write path needs SEPOLIA_RPC_URL, ENS_PARENT_NAME, ENS_OWNER_PRIVATE_KEY in .env.local (read path checked above))
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm spike:s6`

```
> shark-bluff@ spike:s6 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s6-limits-and-accounts.ts

=== S6: transfer-list limits and custodial account time/cost
--- S6 transaction IDs (0):
=== S6 RESULT: BLOCKED (missing OPERATOR_ID, OPERATOR_KEY, HOUSE_ID, HOUSE_KEY, POT_ID, POT_KEY, SHARK_ID, SHARK_KEY: fill OPERATOR_* in .env.local (see .env.example), then run `pnpm run setup`)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm db:migrate`

```
> shark-bluff@ db:migrate /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-migrate.ts

BLOCKED: DATABASE_URL is not set: add the Supabase connection string to .env.local (README: Supabase connection setup)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

### `pnpm db:check`

```
> shark-bluff@ db:check /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-check.ts

BLOCKED: DATABASE_URL is not set: add the Supabase connection string to .env.local (README: Supabase connection setup)
 ELIFECYCLE  Command failed with exit code 2.
exit code: 2
```

## 4. Testnet evidence

- **Hedera testnet:** none. No transactions, schedules, tokens, topics or accounts were
  created, because every Hedera step is BLOCKED.
- **Sepolia:** no transactions. The S5 read check reached Sepolia block 12267163, and an
  earlier run reached block 12267148.
- `docs/evidence.md` records exactly this. There are no mocked entries.

## 5. Schema changes

There is no `schema.sql`: the schema lives in `supabase/migrations/`. One migration was
added; its SQL follows verbatim.

`supabase/migrations/20261203220000_private_schema.sql`:

```sql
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
```

The runner also creates the bookkeeping table `sharkbluff.schema_migrations` (version, name,
checksum, applied_at). No game tables yet; those belong to Phase 1.

## 6. Deviations

1. **Database: Supabase Postgres, not SQLite.** This is the owner's change, and the docs were
   edited within the owner's authorization. Game rules and phase gates are unchanged.
2. **Migrations are applied by a small runner (`pnpm db:migrate`), not the Supabase CLI.**
   - Why: it uses the same zod config, `pg` driver and verified TLS as the server, and it can be
     tested locally.
   - How it works: forward-only, one transaction, checksums for applied files.
   - Caveat: don't also apply the same files with `supabase db push`, which tracks applied
     migrations separately.
3. **ENS: Sepolia runs ENSv2, so S5 uses the ENSv2 path.**
   - The ENS deployments page lists "Sepolia (ENSv2)" and says the ENSv1 Sepolia contracts are
     "no longer in use". PRP §7's v1 instructions (`NameWrapper.setSubnodeRecord`) therefore no
     longer apply on Sepolia, whatever the prize wording.
   - S5 writes records for `<label>.<parent>` to the parent's resolver using
     `setText(bytes dnsName, key, value)` in one `multicall`. It reads them back through the
     Universal Resolver via wildcard.
   - Before sending, it simulates the call, so a missing `ROLE_SET_TEXT` fails without spending
     gas.
4. **Spikes use throwaway "spike tokens", not the game `TOKEN_ID`.** Each has the production
   configuration (same builder, same fee), so the game token's supply and curve stay clean.
5. **System accounts (HOUSE, POT, SHARK) get unlimited automatic token associations (-1).**
   POT collects fees for every spike token, and a bounded number of slots could run out over
   repeated runs. Player accounts keep the PRP's 1.
6. **Choices the PRP leaves open:**
   - Setup balances: HOUSE 100, POT 20, SHARK 20 HBAR, overridable in env.
   - Topic: admin HOUSE; submit key HOUSE or SHARK (threshold 1), so the Shark can pay for its
     own messages.
7. **Dependency versions:**
   - `vite` 8.4.0 and `@vitejs/plugin-react` 6.3.0 are one patch behind latest. Your pnpm
     `minimumReleaseAge` (2880 minutes) rejects the newer releases, and I didn't add exclusions.
   - `protobufjs`'s postinstall stays blocked by pnpm. It is only a version-notice script.
8. **Node engines are `^20.19.0 || >=22.12.0`.** That is Vite 8's floor, inside the PRP's
   "Node 20+".
9. **Database config is stricter than a plain URL:**
   - `DATABASE_URL` may not carry query parameters, because `pg` would let URL TLS options
     silently replace the CA we pass.
   - `DATABASE_CA_CERT` is required for Supabase hosts.
   - TLS can be disabled only for localhost.
10. **`DATABASE_URL` is optional for the Phase 0 server**, which only has a health route.
    Phase 1 makes it required.
11. **Tests exist outside `packages/core/test/` too:** offline Hedera builders, ENS encoding,
    server config and the database, and the `.env.local` writer. AGENTS.md requires core unit
    tests; these add coverage for the other packages.
12. **One of this session's own tests was corrected, not weakened.** In SDK 2.91.0,
    `ScheduleCreateTransaction` getters throw once the transaction is frozen. The test now
    asserts the getters before freezing, then checks the bytes round-trip. No committed test
    existed before this phase.

## 7. Search receipts

- **Repo before Phase 0:** `rg --files --hidden --no-ignore .` returned only
  `./PRP-shark-bluff.md` and `./AGENTS.md`, and `git status` said "not a git repository".
- **No SQLite references remain in the docs:** `rg -n -i 'sqlite|better-sqlite3|schema\.sql|persistent volume' PRP-shark-bluff.md AGENTS.md`
  matched only my sentence "The server needs no persistent volume." (PRP line 227).
- **No secrets in the files to be committed:**
  `rg -n -i --hidden --glob '!.git' --glob '!pnpm-lock.yaml' -e '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' -e '302e020100300506032b657004220420[0-9a-f]{64}' -e 'postgres(ql)?://[^<\s]+:[^<@\s]+@' -e 'sb_secret_' -e 'eyJhbGciOi' .`
  matched only the test fixtures: a fake encoded password in `apps/server/test/config.test.ts`
  lines 9 and 50, and the in-memory PGlite URL in `apps/server/test/db.test.ts` line 41.
- **`.env.local` was never created:** after all script runs, `test -e .env.local` reported
  `no`.
- **ENS prize wording can't be confirmed from the ETHGlobal API:**
  - `GET https://ethglobalskills.vercel.app/api/prizes?sponsor=ENS` returned 10 prize titles
    (Best ENS Integration for AI Agents; Most Creative Use of ENS; Most creative use of ENS
    for DeFi; Integrate ENS; Best use of ENS; Best use of L2 Primary Names; Most Creative Use
    Case; Best L2 Subname Experience with Durin; Best ENS Infrastructure; Best use of ENS🥈).
  - The check printed `mentions ENSv2: false | mentions Agentic Markets: false`.
  - The skill's event list doesn't include an "Agentic Markets" event.
- **ENSv2 facts come from ENS's docs:** docs.ens.domains/learn/deployments,
  /ensv2/tutorial-app-developers, /ensv2/subnames, /ensv2/permissioned-resolver and
  /web/ensv2-readiness.
- **Hashscan accepts the SDK's `0.0.x@seconds.nanos` transaction IDs.** This was checked in the
  explorer source, hiero-ledger/hiero-mirror-node-explorer
  `_frontend/src/utils/parser/TransactionLocParser.ts`.

## 8. Risks, open questions, next steps

**To finish Phase 0, the owner fills `.env.local` locally (never in chat):**

- **Hedera:** `OPERATOR_ID`, `OPERATOR_KEY` and, if the key is raw hex rather than DER,
  `OPERATOR_KEY_TYPE`.
- **Supabase:**
  - `DATABASE_URL`: the session pooler string, port 5432.
  - The CA certificate saved as `certs/supabase-ca.crt`, with `DATABASE_CA_CERT` pointing to it.
  - Optional: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, for the Data API exposure check.
- **ENS:**
  - `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME` and `ENS_OWNER_PRIVATE_KEY`.
  - The parent name must be registered in the Sepolia ENS app, and the owner needs Sepolia ETH.

Then run `pnpm run setup`, `pnpm db:migrate`, `pnpm db:check` and `pnpm spike:s1` …
`pnpm spike:s6`. S2 waits about 2 minutes for the scheduled unfreeze. I record the transaction
IDs here, in `docs/evidence.md` and in the README, apply any fallback, and resubmit Phase 0 for
acceptance.

**Testnet HBAR budget, roughly 270 HBAR:**

- About 140 HBAR in system-account balances.
- About 56 HBAR left behind in throwaway spike accounts, whose keys are discarded.
- Fees, dominated by five token creations at about USD 2 each, charged in HBAR.

**Risks:**

- **S1 subtlety:** with `netOfTransfers=false`, the fee comes out of the receiver's credit.
  If the network treats HOUSE (the treasury) as exempt when *receiving*, sells to HOUSE would
  not be taxed. The PRP's fallbacks cover only HOUSE-*sent* transfers. S1 checks this
  explicitly (case b) and, if it fails, stops with "owner decision needed" instead of guessing.
- **ENSv2 writes are unproven:** the docs don't say whether the owner holds `ROLE_SET_TEXT` on
  the parent's resolver after registering in the ENS app. If not, S5 fails with a revert and
  we choose a fix together:
  - an owned PermissionedResolver set on the parent, or
  - UserRegistry-owned subnames, which give each player a real ENSv2 subname token.
  - This affects Phase 4.
- **The Supabase CA requirement assumes Supabase's own CA signs both the pooler and the direct
  endpoint.** `pnpm db:check` will confirm or refute that.
- **Cross-site cookies (Netlify ↔ Railway):** plan a Netlify `/api` proxy in Phase 4.

**Open questions for the owner:**

1. Does the ENS prize require ENSv2? Sepolia is ENSv2 either way.
2. Should OPERATOR fund player accounts at join (proposed earlier), rather than HOUSE?

**Next phase (Phase 1, only after "go"):** Feature 1 onboarding as planned, now on Postgres:

- Migration for `players`, `chain_ops` and `ledger` (BIGINT money; durable operation and
  transaction IDs).
- Idempotent `POST /api/join` and `GET /api/state` session restore.
- Tests against PostgreSQL.
- Real testnet join latency.
