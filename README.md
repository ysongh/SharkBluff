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

## Known limitations

- Phase 0 spikes have not yet run on testnet (credentials pending); VERIFY results and any
  fallbacks will be recorded here.
- Custodial testnet accounts: the server holds player keys (encrypted). Testnet only, no real funds.
