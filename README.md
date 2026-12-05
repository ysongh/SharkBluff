# Shark Bluff

The shark bluffs. Hold, and the sellers pay you.

A hold-to-earn web game against an AI "Shark", on Hedera testnet with ENS names on Sepolia.
Built during ETHGlobal Agentic Markets. **Status: Phase 4 (ENS names and records, LLM Shark mode,
deployment files), not yet run on testnet, Sepolia or a deployed stack.** The spec is [PRP-shark-bluff.md](PRP-shark-bluff.md); process rules are
in [AGENTS.md](AGENTS.md).

## How a round plays

- Buy DIAM on the bonding curve; holding earns points every second, and the multiplier grows with
  your streak. Any sell (or accepting a Shark offer) pays a 20% exit tax to the pot and forfeits
  your unpaid points.
- **Lock** S / M / L (5% / 15% / 30% of the round) for 1.5x / 2x / 3x: HOUSE freezes your DIAM on
  Hedera, and a scheduled transaction unfreezes it at the lock end. Both links are shown.
- The **Shark** bluffs: dumps, in-game rumors and offers. It commits each plan's hash to HCS before
  acting. Holders on a 2x+ streak get a private **tip** with the plan's real intent.
- **Round end**: the pot is split pro rata by final points, sent by POT, and posted to HCS with a
  hash. Then the exit tax is switched off for a tax-free **cash-out window**, then back on.
- **Verify** (`/verify/<round>`): the browser re-reads the round's HCS messages from the public
  mirror node and recomputes the snapshot commit, every Shark plan and the payout split.
- **ENS** (Sepolia): every player gets `<handle>.<parent>` and the Shark gets `shark.<parent>`,
  with reputation records updated at each round end. The UI reads them live (`/shark` for the
  Shark's profile, badges for players).

## Setup

Requirements: Node `^20.19.0 || >=22.12.0`, pnpm 10.

1. `pnpm install`
2. `cp .env.example .env.local`, then fill in `.env.local` locally (never commit it, never paste it anywhere):
   - `OPERATOR_ID` / `OPERATOR_KEY`: a Hedera **testnet** account with HBAR.
   - Database settings: see [Supabase connection setup](#supabase-connection-setup).
   - ENS (Sepolia): `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME`, `ENS_OWNER_PRIVATE_KEY` (the parent
     name's owner, with Sepolia ETH). Without them, names are shown as pending and nothing is written.
   - LLM Shark (optional): `SHARK_MODE=llm` and `ANTHROPIC_API_KEY` (Claude Opus 5.5 by default;
     `LLM_MODEL` to change it), or `LLM_PROVIDER=openai` with `OPENAI_API_KEY` and `LLM_MODEL`.
3. `pnpm run setup`: creates HOUSE, POT, SHARK, the DIAM token and the HCS topic and writes them
   to `.env.local` (the server signs as POT for payouts, so it needs `POT_KEY` too). It is
   idempotent and never prints keys.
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
9. `pnpm e2e`: one fast round (`E2E_ROUND_SECONDS`, default 180) with bots on testnet through the
   real server: a lock with its scheduled unfreeze, payouts, the cash-out window and the Verify
   checks, plus the ENS writes when configured. It prints PASS/FAIL and every transaction ID with
   a Hashscan or Etherscan link (about 6 minutes; up to 5 more for ENS).
10. `pnpm ens:setup`: writes `shark.<parent>`'s records on Sepolia (description, url, role, Hedera
    account, and the ENSIP-26 `agent-context` / `agent-endpoint[web]` records) in one multicall and
    reads them back. Player records are written by the server's ENS queue.
11. `pnpm check:llm` (only for `SHARK_MODE=llm`): one decision and two rumor self-checks with the
    configured model. Three paid API calls.

## Deploy

The web app goes to Netlify and the server to Railway, Render or Fly (PRP §8). Run
`pnpm db:migrate` against the production `DATABASE_URL` first: the server refuses to start with
pending migrations.

**Server** (Docker, built from the repository root with `apps/server/Dockerfile`):

- Railway: a service from this repo; set the Dockerfile path to `apps/server/Dockerfile`.
- Render: a Docker web service; Dockerfile path `apps/server/Dockerfile`, Docker context `.`.
- Fly: `fly launch --dockerfile apps/server/Dockerfile` from the repository root.
- Environment: everything in `.env.example` that applies (Hedera, database, server, ENS, LLM),
  plus `NODE_ENV=production`, `TRUST_PROXY=true` and `PUBLIC_BASE_URL` set to the Netlify site's
  URL. `DATABASE_CA_CERT` can hold the PEM itself instead of a path. The image listens on
  `0.0.0.0:8787` (`PORT` overrides it); the health check is `GET /api/health`.
- Run one server instance: the trade queue, timers and the Shark live in memory.

**Web** (Netlify, base directory `apps/web`):

- Set `API_ORIGIN` to the server's https origin (e.g. `https://sharkbluff-server.up.railway.app`).
  The build writes `dist/_redirects` so `/api` is proxied to the server and the session cookie
  stays first-party. Leave `VITE_API_URL` empty.
- Optional: `VITE_SEPOLIA_RPC_URL` for the live ENS reads. It ships in the browser bundle, so use
  a public endpoint or one restricted to the site's domain, never a private key.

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
| `pnpm e2e` | A fast testnet round with bots, locks, payouts, the cash-out window and ENS writes |
| `pnpm ens:setup` | Writes `shark.<parent>`'s base and ENSIP-26 records on Sepolia |
| `pnpm check:llm` | Live check of the LLM Shark (3 paid API calls) |

## Known limitations

- Phase 0 spikes have not yet run on testnet (credentials pending); VERIFY results and any
  fallbacks will be recorded here.
- Custodial testnet accounts: the server holds player keys (encrypted). Testnet only, no real funds.
- Phase 1 (core loop) was built before the Phase 0 spikes ran, on the owner's instruction. The sell
  path assumes VERIFY S1 (a player-sent transfer is taxed 20% to POT): every sell checks the
  record and logs `taxMismatch` in the ledger if the network assessed something else.
- Trades run one at a time (one server instance), so each is priced on the latest supply. Expect
  a few seconds per trade while Hedera reaches consensus.
- Rounds start by admin.
- ENS writes (Phase 4) follow S5: Sepolia runs ENSv2, and `<label>.<parent>` records are written to
  the parent's resolver (keyed by DNS-encoded name) and resolve by wildcard through the Universal
  Resolver. This is unproven on Sepolia: if the parent owner lacks `ROLE_SET_TEXT` on that resolver,
  every write fails its simulation (no gas spent) and the names stay pending until the owner picks
  another ENSv2 subname model. The ENSIP-26 agent keys are a draft standard.
- The LLM Shark has only been tested against fake providers. Every model output is validated by
  the same schema and limits as the scripted Shark, invalid output becomes a wait, rumors also pass
  an LLM self-check, and the model's own reasons for waiting stay off HCS so its plan stays secret.
- Netlify's proxy may cut the SSE stream now and then; the page reconnects by itself and gets the
  full state again.
- The Shark runs in scripted mode (Phase 2); `SHARK_MODE=llm` arrives in Phase 4. At round start it is
  topped up to `SHARK_START_TOKENS` / `SHARK_START_HBAR`, not given a fresh grant every round.
- With the PRP defaults, the Shark alone can move the price at most about 7.8% inside the 60 s crash
  window (10% of its DIAM per 20 s tick, 20% tax), just under `CRASH_DROP_PCT=8`: a crash also needs
  other sellers. For demo rounds, `CRASH_DROP_PCT=6` or `SHARK_TICK_SECONDS=10` makes one likely.
- Locks (Phase 3) assume VERIFY S2: TokenUnfreeze can be a long-term scheduled transaction on
  testnet. If a schedule cannot be created, or has not run 15 s after the lock end, the server
  unfreezes the account itself and posts `unlock` to HCS with that transaction ID (the PRP's
  fallback, always on). An admin ending a round early unfreezes open locks at once.
- Payouts go out in batches of `PAYOUT_BATCH_SIZE` (9) recipients per POT transfer until VERIFY S6
  measures the real transfer-list limit. POT pays their fees from its own HBAR (`SETUP_POT_HBAR`).
- Clearing the exit tax affects every DIAM transfer, so during the cash-out window only sells are
  open, the Shark and bots sit out, and no new round can start until the tax is restored. A server
  restart during the window restores the tax on its next tick once the window has passed.
- Bots share the pot like players; set `PAYOUT_TO_BOTS=false` to pay people only.
- Loyal-holder tips live in server memory: a restart drops open tips (the plans stay committed on
  HCS and are still revealed).
- The mirror reconciliation (every 10 s) checks player accounts. HOUSE, POT and SHARK balances come
  from the server's own receipts.
