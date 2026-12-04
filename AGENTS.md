# AGENTS.md — Shark Bluff

Process rules for any coding agent working in this repo. **The spec is `PRP-shark-bluff.md`; it is the source of truth for what to build.** This file covers how to work. If the two conflict, stop and ask.

## Working in phases

- Build one phase of the PRP (§11) per run. When the phase is done, **stop and report**. Do not start the next phase until the owner replies "go".
- Write each report to `docs/reports/phase-N.md` and paste the same report in chat.
- If the spec is ambiguous, pick the simplest reading that meets PRP §3. Record it under "Deviations" and keep going. Stop and ask only if the choice is hard to undo.
- Don't edit `PRP-shark-bluff.md` or this file unless the owner asks.

## Report format (every phase)

1. **Summary**: what works now.
2. **Files changed.**
3. **Commands run**, each followed by its **actual output pasted verbatim**. Never predict or restate expected test counts; paste the runner's real counter lines.
4. **Testnet evidence**: tx IDs, schedule IDs, the topic ID, Hashscan links. Append the same entries to `docs/evidence.md`.
5. **Schema changes**: list every new file in `supabase/migrations/` and paste its SQL verbatim. Migrations are append-only: never edit or delete one that has been applied.
6. **Deviations** from the PRP, with the reason.
7. **Search receipts**: any claim that something doesn't exist or isn't referenced must include the search command (e.g. `rg -n 'pattern'`) and its output.
8. **Risks, open questions, next-phase plan.**

## Tests

- Unit tests live in `packages/core/test/`, one file per module. Use `node:test` run under **tsx, importing the real modules** (no copies, no re-implementations).
- Required coverage is listed in PRP §12.
- Invariant for every phase: **0 failures, and no assertions removed or weakened** compared with the committed tests. If a test is wrong, fix it and explain why in the report.
- Testnet scripts (`scripts/spikes/*`, `scripts/e2e-testnet.ts`) must print PASS/FAIL and every tx ID they create.
- Database tests run against PostgreSQL: a disposable local database, never the Supabase project. If no database or no credentials are available, report those checks as BLOCKED. Mocked tests never prove Supabase or Hedera connectivity.

## Commits

- Commit at the end of each phase: `phase-N: short summary`.
- In commit messages, use **single quotes** for any quoted text. Never use double quotes.
- Never commit `.env*` (only `.env.example`, with placeholders), `data/`, `*.db`, database URLs or passwords, or anything containing a key.

## Safety

- **Hedera testnet and ENS on Sepolia only.** No mainnet, no real funds.
- Never print, log or commit a private key. Custodial keys are encrypted at rest (AES-256-GCM, `ENCRYPTION_KEY`) and never leave the server. `ENCRYPTION_KEY` lives in the server environment, never in the database.
- The database is Supabase Postgres, reached only by the Fastify server through a server-only `DATABASE_URL`. Never print credentials, and never ask the owner to paste secrets into chat.
- Never delete, reset or drop a database or its data. Migrations only add.
- Shark rumors are in-game fiction only: no real people, companies, tokens, projects, URLs or real-world claims. They must pass `rumorFilter.ts` before posting.
- Write all code fresh during the event. Open-source libraries are fine; don't copy code from other projects.

## Code conventions

- TypeScript strict, ESM, Node 20+, pnpm workspace.
- Validate env and all external input with zod.
- **`packages/core` is pure**: no network, file, database or clock access (pass `now` in). All game rules live there.
- Dependency direction:
  - `web → core` (types only)
  - `server → core, hedera, ens`
  - `hedera` and `ens` import nothing internal
- **Money is integers**: tinybars for HBAR, smallest units for DIAM (2 decimals). No floats in settlement. Round **down** what players receive and **up** what they're charged. Store them as Postgres `BIGINT`, handle them as `bigint` in Node, and serialize them as decimal strings in JSON.
- All chain calls go through `packages/hedera` or `packages/ens`. Every on-chain action records its tx ID in the `ledger` table.
- The mirror node lags consensus by a few seconds. Use the server's own receipts as the source of truth, and never block the UI on the mirror.
- The UI reads ENS values live via viem. **Never hard-code an ENS name, record or stat.**
- Before adding a table, check `supabase/migrations/` for an existing one that fits. App tables live in the `sharkbluff` schema, which the Supabase Data API does not expose.
- No Supabase Auth or Realtime: Fastify owns onboarding, sessions (httpOnly cookie), game logic, Hedera signing, bots and SSE.
- Player creation and duplicate requests are protected by database transactions and unique constraints. A database transaction does not make a Hedera operation atomic: persist the operation and its Hedera transaction ID before submitting, and recover uncertain outcomes from receipts or the mirror node.

## VERIFY items

PRP items marked **VERIFY** (spikes S1–S6) are assumptions about Hedera/ENS behavior.
- Prove each one on testnet in Phase 0, with tx IDs, before building on it.
- If one fails, use the PRP's listed fallback and record it in the report, `docs/evidence.md`, and the README's "Known limitations" section.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install dependencies |
| `pnpm dev` | Web + server in watch mode |
| `pnpm test` | All unit tests |
| `pnpm run setup` | Creates accounts, token and topic; writes `.env.local`. Always use `run`, because `pnpm setup` is a pnpm built-in. |
| `pnpm spike:s1` … `pnpm spike:s6` | Phase 0 spikes |
| `pnpm db:migrate` | Applies new SQL migrations from `supabase/migrations/` to `DATABASE_URL` |
| `pnpm db:check` | Checks the database connection, TLS, `BIGINT` precision, applied migrations and schema privacy |
| `pnpm e2e` | 3-minute testnet round with bots |
