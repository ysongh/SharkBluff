# Shark Bluff

The shark bluffs. Hold, and the sellers pay you.

A hold-to-earn web game against an AI "Shark", on Hedera testnet with ENS names on Sepolia.
Built during ETHGlobal Agentic Markets. **Status: Phase 0 (scaffold and spikes).** The spec
is [PRP-shark-bluff.md](PRP-shark-bluff.md); process rules are in [AGENTS.md](AGENTS.md).

## Setup

Requirements: Node `^20.19.0 || >=22.12.0`, pnpm 10.

1. `pnpm install`
2. `cp .env.example .env.local`, then fill in `.env.local` locally (never commit it, never paste it anywhere):
   - `OPERATOR_ID` / `OPERATOR_KEY`: a Hedera **testnet** account with HBAR.
   - Database settings: see [Supabase connection setup](#supabase-connection-setup).
   - ENS (Sepolia, for spike S5): `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME`, `ENS_OWNER_PRIVATE_KEY`.
3. `pnpm run setup`: creates HOUSE, POT, SHARK, the DIAM token and the HCS topic and writes them
   to `.env.local`. It is idempotent and never prints keys.
4. `pnpm db:migrate`, then `pnpm db:check`.
5. Spikes: `pnpm spike:s1` … `pnpm spike:s6` (exit code 0 PASS, 1 FAIL, 2 BLOCKED).
6. Play locally: `pnpm dev`, open http://localhost:5173, pick a handle. Points accrue only during a
   round; start one with
   `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{"seconds":600}' http://127.0.0.1:8787/api/admin/round/start`.
7. `pnpm check:core-loop`: one real join, buy and sell on testnet through the server; prints the
   tx IDs and the measured join latency. It keeps its test player (handle `p1-…`).
8. Bots: `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{"count":8}' http://127.0.0.1:8787/api/admin/bots`
   creates custodial bot players (each funded with START_HBAR by OPERATOR). Bots, the Shark and
   the game clock (snapshots, crashes, round end) run on their own while a round is live.

## Supabase connection setup

The Fastify server is the **only** database client: it connects with a `pg` pool using a
server-only `DATABASE_URL`. There is no Supabase Auth or Realtime: sessions are httpOnly
cookies, and SSE comes from Fastify.

1. Create a Supabase project. In **Connect**, copy the connection string:
   - **Session pooler** (port 5432, IPv4): the default for a long-running server on
     Railway/Render.
   - **Direct connection** (`db.<ref>.supabase.co:5432`): only if the server host has IPv6
     (Supabase's direct connection is IPv6 unless you buy the IPv4 add-on).
   - Not the **transaction pooler** (port 6543): it is meant for serverless functions.
     `pnpm db:check` warns if you use it.
2. Put it in `.env.local` as `DATABASE_URL` with the real password. Leave out query
   parameters: TLS is configured separately, because `pg` would let URL TLS options
   override the CA certificate.
3. Download the project's CA certificate (Database settings > SSL configuration), save it as
   `certs/supabase-ca.crt` (gitignored), and set `DATABASE_CA_CERT` to that path. With
   `DATABASE_SSL=verify-full`, the server checks the certificate chain and the hostname.
   Consider also enabling **Enforce SSL**.
4. Keep the `sharkbluff` schema **out of** the Data API (Project Settings > Data API >
   Exposed schemas: leave the default). The first migration also revokes `anon`,
   `authenticated` and `service_role`. If the app never uses the Data API, you can turn it off.
5. `pnpm db:migrate` applies `supabase/migrations/` forward-only in one transaction. Use it
   instead of `supabase db push`: the two tools track applied migrations separately.
6. `pnpm db:check` verifies the connection mode, verified TLS, `BIGINT` precision, applied
   migrations and schema privacy. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to also
   confirm that the Data API refuses the schema.

`ENCRYPTION_KEY` (custodial key encryption) stays in the server environment, never in the
database. The server needs no persistent volume.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Web (Vite) + server (Fastify) in watch mode |
| `pnpm test` | All unit and database tests (database tests use an in-memory local PostgreSQL, never Supabase) |
| `pnpm typecheck` | TypeScript in every package and in `scripts/` |
| `pnpm run setup` | Creates the testnet accounts, token and topic; writes `.env.local` |
| `pnpm spike:s1` … `pnpm spike:s6` | Phase 0 spikes |
| `pnpm db:migrate` / `pnpm db:check` | Apply migrations / check the database |
| `pnpm check:core-loop` | Phase 1 testnet check: join, buy, sell through the real server |

## Known limitations

- Phase 0 spikes have not yet run on testnet (credentials pending); VERIFY results and any
  fallbacks will be recorded here.
- Custodial testnet accounts: the server holds player keys (encrypted). Testnet only, no real funds.
- Phase 1 (core loop) was built before the Phase 0 spikes ran, on the owner's instruction. The sell
  path assumes VERIFY S1 (a player-sent transfer is taxed 20% to POT): every sell checks the
  record and logs `taxMismatch` in the ledger if the network assessed something else.
- Trades run one at a time (one server instance), so each is priced on the latest supply. Expect
  a few seconds per trade while Hedera reaches consensus.
- Rounds start (admin) and stop accruing at their end; payouts, the fee waiver and the cash-out
  window arrive in Phase 3. ENS names are shown as pending until Phase 4.
- The Shark runs in scripted mode (Phase 2); `SHARK_MODE=llm` arrives in Phase 4. At round start it is
  topped up to `SHARK_START_TOKENS` / `SHARK_START_HBAR`, not given a fresh grant every round.
- With the PRP defaults, the Shark alone can move the price at most about 7.8% inside the 60 s crash
  window (10% of its DIAM per 20 s tick, 20% tax), just under `CRASH_DROP_PCT=8`: a crash also needs
  other sellers. For demo rounds, `CRASH_DROP_PCT=6` or `SHARK_TICK_SECONDS=10` makes one likely.
- The diamond bot's early M lock waits for locks (Phase 3).
