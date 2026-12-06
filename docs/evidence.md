# Evidence

Real on-chain evidence only: transaction, schedule, token, topic and account IDs with
Hashscan (Hedera testnet) or Etherscan (Sepolia) links. Mocked or local results never go here.
This file feeds the README's Hedera feature map.

## Phase 0 (2026-12-03)

### Hedera testnet

No entries yet. `pnpm run setup` and spikes S1, S2, S3, S4 and S6 are BLOCKED: no operator
credentials are configured, so nothing was submitted to the network.

### ENS (Sepolia)

No transactions yet (the S5 write path is BLOCKED on `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME` and
`ENS_OWNER_PRIVATE_KEY`).

Read-only check (S5 part A, no transaction): `ur.integration-tests.eth` resolved to
`0x2222222222222222222222222222222222222222` through the Sepolia Universal Resolver
(`0xeeeeeeee14d718c2b47d9923deab1335e144eeee`, as configured in viem 2.58.8) at block 12267163
(final Phase 0 run; also at block 12267148 in an earlier run).
ENS publishes this name as the ENSv2-readiness check (docs.ens.domains/web/ensv2-readiness).

## Phase 1 (2026-12-04)

### Hedera testnet

No entries yet. `pnpm check:core-loop` (one real join, buy and sell through the server) is
BLOCKED: no `DATABASE_URL` and no Hedera credentials are configured, so nothing was submitted.

## Phase 2 (2026-12-04)

### Hedera testnet

No entries yet. The Shark's funding, trades, offers and HCS messages, the bots' accounts and the
game's HCS log were exercised only against a fake gateway in tests. Every testnet step is BLOCKED:
no `.env.local` (Hedera credentials, `DATABASE_URL`) is configured, so nothing was submitted.

## Phase 3 (2026-12-05)

### Hedera testnet

No entries yet. Locks (freeze, long-term scheduled unfreeze, the server-timer fallback), the
round-end payouts from POT, the fee-schedule waiver and restore, the `lock` / `unlock` /
`round_payouts` / `round_end` HCS messages and the mirror reconciliation were exercised only
against a fake gateway in tests. `pnpm e2e` and every other testnet step are BLOCKED: no
`.env.local` (Hedera credentials, `DATABASE_URL`) is configured, so nothing was submitted.

## Phase 4 (2026-12-05)

### Hedera testnet

No entries yet. `pnpm e2e` is BLOCKED: no `.env.local` (Hedera credentials, `DATABASE_URL`).

### ENS (Sepolia)

No transactions yet. `pnpm ens:setup` and the server's ENS queue are BLOCKED on
`SEPOLIA_RPC_URL`, `ENS_PARENT_NAME` and `ENS_OWNER_PRIVATE_KEY`. The queue was exercised only
against a fake writer in tests.

### LLM

No live calls. `pnpm check:llm` is BLOCKED: no `ANTHROPIC_API_KEY` (and no other credential
source) on this machine.

### Deployment

No deployment. Netlify and Railway/Render/Fly need the owner's accounts; the Docker image was not
built here (the Docker daemon was not running).


## Phase 5 (2026-12-05)

No entries. Phase 5 is documentation only (feature freeze): nothing was submitted to Hedera
testnet or Sepolia. The README's Hedera feature map still marks every example as pending, and
[submission-checklist.md](submission-checklist.md) lists the runs that will fill it.
