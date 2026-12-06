# Shark Bluff

**The shark bluffs. Hold, and the sellers pay you.**

Shark Bluff is a hold-to-earn web game against an AI "Shark". It runs on Hedera testnet, and players have ENS names on Sepolia.
Built during ETHGlobal Agentic Markets.

> **Status:** the game is built and unit-tested.
>
> - **On Hedera testnet and Supabase (2026-12-06):** setup, spikes S1–S4 and S6, the database
>   checks, a real join, buy and sell through the server, and a full 3-minute round with bots
>   (`pnpm e2e`) all ran. S1 led to the
>   [sell desk](#known-limitations), and S2 uses the PRP's fallback.
> - **Not yet run:** the ENS writes on Sepolia and the deployment.
>
> Real results go to [docs/evidence.md](docs/evidence.md) first, then into this README.

| | |
|---|---|
| Live demo | _pending deployment_ |
| Demo video | _pending_ ([script](docs/demo-script.md)) |
| HCS topic (every game event) | [`0.0.11756682`](https://hashscan.io/testnet/topic/0.0.11756682) |
| DIAM token | [`0.0.11756680`](https://hashscan.io/testnet/token/0.0.11756680) |
| The Shark's ENS name | `shark.<parent>`, where `<parent>` is `ENS_PARENT_NAME` (_pending `pnpm ens:setup`_) |
| Spec and process rules | [PRP-shark-bluff.md](PRP-shark-bluff.md), [AGENTS.md](AGENTS.md) |
| Submission checklist | [docs/submission-checklist.md](docs/submission-checklist.md) |

## How to play

1. Open the site, type a handle and press **Join**. The server creates and funds a Hedera
   testnet account for you. You need no wallet, and no real money is involved.
2. **Buy DIAM, then hold it.** Your points grow every second, and the longer your streak, the
   faster they grow.
3. **Don't let the Shark scare you out.** It dumps DIAM, posts rumors and offers to buy your DIAM
   above market. Selling pays a 20% exit tax into the pot and wipes your unpaid points.
4. **Lock** (S / M / L) to multiply your points. Your DIAM is frozen on Hedera, so you can't
   panic-sell even if you want to.
5. At round end the pot is split by points. Open **Verify this round** to check every
   commitment yourself.

### The rules in brief

- **Market:** buy DIAM on the bonding curve. Holding earns points every second, and the
  multiplier grows with your streak (1x, then 1.5x, 2x and 3x at 10%, 30% and 60% of the round).
- **Selling:** any sell, or accepting a Shark offer, pays a 20% exit tax to the pot and forfeits
  your unpaid points. Hedera itself takes the tax: it is a custom fee on the token. The sell
  dialog shows the exact cost first.
- **Locks:** S / M / L (5% / 15% / 30% of the round) multiply your points by 1.5x / 2x / 3x.
  HOUSE freezes your DIAM on Hedera, and it is unfrozen when the lock ends. Testnet refuses to
  schedule the unfreeze (spike S2), so the server unfreezes it and logs `unlock` to HCS. The
  freeze and the unfreeze are both linked.
- **The Shark** bluffs with dumps, in-game rumors and offers. It commits each plan's hash to HCS
  before acting.
- **Tips:** holders on a 2x+ streak get a private tip with the plan's real intent ("shakeout" or
  "real exit"). The plan behind the tip was committed before the Shark acted, so the tip can be
  checked later.
- **Snapshots and crashes:** 3 hidden snapshot times give holders bonus points; their times are
  committed at round start. After a crash (a fast price drop), holders who didn't sell during the
  next 60 s get a survivor bonus.
- **Round end:**
  - the pot is split pro rata by final points and sent by POT;
  - the split is posted to HCS with a hash;
  - then the exit tax is switched off for a tax-free **cash-out window**, and switched back on
    after it.
- **Verify** (`/verify/<round>`): the browser re-reads the round's HCS messages from the public
  mirror node and recomputes:
  - the snapshot commitment;
  - every Shark plan;
  - the payout split.
- **ENS** (Sepolia):
  - every player gets `<handle>.<parent>`, and the Shark gets `shark.<parent>`;
  - reputation records are updated at each round end;
  - the UI reads them live: `/shark` for the Shark's profile, badges for players.

## Architecture

```
 Browser: React + Vite + Tailwind (Netlify)
   /             join with a handle (no wallet)
   /play         trade, lock, offers, Shark feed, tips  <--- SSE from the server: full state, then diffs
   /verify/:id   re-hashes the round's HCS messages     ---> Hedera mirror node (public REST)
   /shark        the Shark's ENS profile                ---> Sepolia, viem getEnsText (live reads)
        |
        | /api  (Netlify proxy: the session cookie stays first-party)
        v
 Fastify server (Docker on Railway / Render / Fly; one instance)
   routes/   join, buy, sell (with a dry run), lock, offers, state + SSE, verify, admin
   game/     market, points, snapshots, crashes, locks, settlement, reconcile (every 10 s)
   shark/    scripted brain (default) or LLM brain  ---> Claude or OpenAI (LLM mode only)
   bots/     paper, diamond, swing, herd
   chain/    Hedera gateway (write-ahead chain_ops), HCS log, ENS job queue
        |                          |                                   |
        | pg over verified TLS     | @hiero-ledger/sdk                 | viem: one resolver multicall per name
        v                          v                                   v
 Supabase Postgres          Hedera testnet                       Sepolia ENS (ENSv2)
 schema sharkbluff          DIAM token (HTS, 20% fee to POT)     shark.<parent>
 (not on the Data API)      buys from HOUSE, sells to DESK       <handle>.<parent>
                            freeze / unfreeze (locks)            text records
                            atomic HBAR + DIAM transfers
                            HCS topic; mirror node reads

 packages/core    pure game rules (curve, points, forfeit, locks, snapshots, payouts); no I/O
 packages/hedera  transaction builders, mirror-node readers  (imports nothing internal)
 packages/ens     name and record helpers for Sepolia        (imports nothing internal)
```

- **The sell desk:** buys come from HOUSE, the token's treasury, but sells and Shark dumps send
  their DIAM to DESK, a plain account. Hedera exempts the treasury from custom fees even when it
  receives (spike S1), so only a sell to DESK pays the 20% exit tax. DESK's DIAM counts as the
  house's inventory, and the server never signs for it.
- **The server is the only signer:** for HOUSE, POT, SHARK, the bots and every custodial player.
  Player keys are encrypted at rest with AES-256-GCM, and `ENCRYPTION_KEY` lives only in the
  server's environment.
- **Write-ahead on-chain operations:** every operation is stored, with its transaction ID, before
  it is submitted. After a restart, an uncertain outcome is resolved from receipts or the mirror
  node. Every on-chain action lands in the `ledger` table with its transaction ID.
- **Source of truth:** the server's own receipts. The mirror node is only for reconciliation and
  for the Verify page, and the UI never waits on it.
- **The browser imports only types** from `packages/core`. The Verify page's hash checks
  (`apps/web/src/lib/verify.ts`) are written separately from the server's code, and a test pins
  them to core's implementation.

## Hedera feature map

Every row is implemented and tested without a network: transaction builders offline, server flows
against a fake gateway.

- **Testnet examples:** they come from the spikes, run on 2026-12-06 on throwaway tokens with the
  game's fee configuration. [docs/evidence.md](docs/evidence.md) lists every transaction.
- **Round examples:** they come from the full round `pnpm e2e` ran on the game token.

| Feature | What it does in the game | Code | Testnet example |
|---|---|---|---|
| HTS custom fee | The 20% exit tax: a fractional fee (1/5, collected by POT). Sells go to the sell desk, because Hedera exempts the treasury (HOUSE) | `packages/hedera/src/token.ts` (`exitTaxFees`, `buildDiamTokenCreate`), `apps/server/src/game/trading.ts`, `scripts/setup.ts` | Game token [`0.0.11756680`](https://hashscan.io/testnet/token/0.0.11756680). A 50.00 DIAM sell to the desk, 10.00 taxed to POT: [`0.0.11756677@1796532679.038885415`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532679.038885415) (S1) |
| Freeze | A lock freezes the player's DIAM (`TokenFreezeTransaction`, HOUSE holds the freeze key) | `packages/hedera/src/freeze.ts` (`buildFreeze`), `apps/server/src/game/locks.ts` | [`0.0.11756677@1796531831.583543671`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531831.583543671); a sell while frozen fails with `ACCOUNT_FROZEN_FOR_TOKEN`: [`0.0.11756677@1796531831.156077861`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531831.156077861) (S2). A player's lock in a round: [`0.0.11756677@1796565958.068630183`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565958.068630183) (e2e) |
| Unfreeze at lock end | The PRP planned a long-term scheduled `TokenUnfreezeTransaction`, but testnet refuses to schedule it. The server unfreezes at the lock's end instead and posts `unlock` to HCS (the PRP's fallback) | `packages/hedera/src/freeze.ts` (`buildUnfreeze`, `buildScheduledUnfreeze`), `apps/server/src/game/locks.ts` | Schedule refused (`SCHEDULED_TRANSACTION_NOT_IN_WHITELIST`): [`0.0.11756677@1796531835.068318354`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531835.068318354); unfreeze at lock end: [`0.0.11756677@1796531880.322037234`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531880.322037234) (S2). In a round: [`0.0.11756677@1796565970.751179633`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565970.751179633) (e2e) |
| Fee-schedule update | Clears the fee for the tax-free cash-out window, then restores it (`TokenFeeScheduleUpdateTransaction`) | `packages/hedera/src/token.ts` (`buildFeeScheduleUpdate`), `apps/server/src/game/settlement.ts` | Clear: [`0.0.11756677@1796532699.477454761`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532699.477454761); restore: [`0.0.11756677@1796532700.056521762`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.056521762) (S4). The game token's cash-out window: [`0.0.11756677@1796566147.238735613`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566147.238735613), then [`0.0.11756677@1796566268.913716693`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566268.913716693) (e2e) |
| Atomic swaps | Every buy, sell and accepted Shark offer is one `TransferTransaction` with the HBAR and DIAM legs, signed by both parties | `packages/hedera/src/transfers.ts` (`buildTransfer`), `apps/server/src/game/trading.ts` | Buy: [`0.0.11756677@1796532691.055699942`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532691.055699942); sell to the desk: [`0.0.11756677@1796532691.667528238`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532691.667528238) (S3). Through the server: buy [`0.0.11756677@1796565406.040797325`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565406.040797325), sell [`0.0.11756677@1796565409.462551721`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565409.462551721) (`pnpm check:core-loop`); a Shark dump [`0.0.11756679@1796565979.968323729`](https://hashscan.io/testnet/transaction/0.0.11756679@1796565979.968323729) (e2e) |
| HCS commit/reveal | Snapshot times and Shark plans are hashed (SHA-256 of canonical JSON) and committed to HCS before they matter, then revealed; the payout split is posted with its hash | `packages/hedera/src/hcs.ts`, `apps/server/src/chain/hcsLog.ts`, `apps/server/src/game/snapshots.ts`, `apps/server/src/shark/service.ts`, `packages/core/src/snapshots.ts`, `packages/core/src/payout.ts`; checked in `apps/web/src/lib/verify.ts` | Topic [`0.0.11756682`](https://hashscan.io/testnet/topic/0.0.11756682). Round 2 posted 19 messages, ending with `round_end` at sequence 23. e2e re-hashed the snapshot commit, the Shark's plan and the payout split, and all matched |
| Mirror-node reconciliation | Every 10 s, each player's DIAM balance is checked against the mirror node; a transfer the server didn't make is recorded as `external`, and an outflow forfeits points | `apps/server/src/game/reconcile.ts`, `packages/hedera/src/mirror.ts` | Read-only, no transaction of its own |
| Payouts | POT pays the pot pro rata in batched transfers, and the split's hash goes to HCS | `apps/server/src/game/settlement.ts`, `packages/core/src/payout.ts`, `packages/hedera/src/transfers.ts` (`fanOut`) | One POT transfer to 9 recipients: [`0.0.11756678@1796531901.680209374`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531901.680209374); 10 exceed the 10-entry limit: [`0.0.11756678@1796531901.829696059`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531901.829696059) (S6). Round 2's payout to 5 players: [`0.0.11756678@1796566138.699127300`](https://hashscan.io/testnet/transaction/0.0.11756678@1796566138.699127300) (e2e) |
| Custodial accounts | Join creates and funds a testnet account (`maxAutomaticTokenAssociations = 1`), so judges need no wallet | `packages/hedera/src/accounts.ts`, `apps/server/src/game/join.ts`, `apps/server/src/security/crypto.ts` | [`0.0.11756281@1796531888.277150372`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531888.277150372); median 774 ms and a 1.0006 HBAR fee over 12 creations (S6). A full join through the server took 2384 ms: [`0.0.11756281@1796565398.874874133`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565398.874874133) (`pnpm check:core-loop`) |

The topic carries these message types: `round_start`, `snapshot_hit`, `snapshot_reveal`,
`crash_start`, `crash_end`, `shark_plan_commit`, `shark_action`, `rumor`, `shark_plan_reveal`,
`lock`, `unlock`, `round_payouts` and `round_end` (`apps/server/src/chain/hcsLog.ts`).

## The Shark (the agent)

- **Its own account and fees:** the Shark has its own Hedera account (`SHARK_ID`, created by
  `pnpm run setup`). It pays for its own trades and its own HCS messages.
- **Every tick** (`SHARK_TICK_SECONDS`, 20 s) it reads a compact summary of the market and picks
  one tool: `plan`, `dump`, `buy`, `rumor`, `offer` or `wait`.
- **Validation:** every choice is checked against a zod schema and clamped (at most 10% of its
  DIAM or HBAR per tick, at most 3 offers per player per round). An invalid choice becomes `wait`.
- **Plans are committed first:** a `dump` or `offer` sequence needs a plan whose hash is already on
  HCS. The plan is revealed after its horizon, which is what makes the loyal-holder tips
  checkable.
- **How it profits:** it dumps to scare holders, they panic-sell, and it buys back cheaper. Its PnL
  is marked to market (`HBAR + DIAM × price − baseline`). PnL is shown live and posted in
  `round_end`, and each round's PnL is added to the total in its ENS record. In its first full testnet round
  (3 minutes, `pnpm e2e`) it lost 28.63 HBAR. Its dumps are taxed 20% like anyone's, and that tax
  filled a 1,400.85 DIAM pot for the holders.
- **Rumors** are in-game fiction only. A pattern filter (`apps/server/src/shark/rumorFilter.ts`)
  checks each one, and in LLM mode an LLM self-check does too. A rumor that fails is dropped.
- **Two modes:**
  - **scripted** (default, `apps/server/src/shark/scripted.ts`): plan a shakeout, dump 5–8%, post
    a rumor, make offers to the top-streak players, then buy back after the horizon. Near the end
    of a round it plans a real exit instead.
  - **LLM** (`SHARK_MODE=llm`, `apps/server/src/shark/llm/`): Claude Opus 5.5 by default
    (`LLM_PROVIDER=anthropic`) or an OpenAI model, through tool calling. It gets the same tools,
    the same schema and the same limits.

## ENS (Sepolia)

- **Names:**
  - `shark.<parent>` for the Shark, written by `pnpm ens:setup`;
  - `<handle>.<parent>` for every player and bot, queued at join. A join never waits for ENS.
  - `<parent>` is `ENS_PARENT_NAME`. The UI takes every name from the server's state and
    hard-codes none.
- **Records:**

| Key | Who | Value |
|---|---|---|
| `description`, `url` | everyone | who this is; the game's URL |
| `com.sharkbluff.role` | everyone | `agent`, `player` or `bot` |
| `com.sharkbluff.hedera` | everyone | the Hedera account ID it plays with |
| `com.sharkbluff.best_streak_seconds`, `com.sharkbluff.crashes_survived`, `com.sharkbluff.rounds_played`, `com.sharkbluff.top3_finishes` | players and bots | stats, updated at each round end |
| `com.sharkbluff.pnl_hbar_total`, `com.sharkbluff.rounds_beat_crowd`, `com.sharkbluff.rounds_lost` | the Shark | stats, updated at each round end |
| `agent-context`, `agent-endpoint[web]` | the Shark | ENSIP-26 agent records (a draft standard): what the agent is, its Hedera account and HCS topic, and where to watch it |

- **Writes** (`apps/server/src/chain/ensJobs.ts`, `packages/ens/src/records.ts`):
  - one resolver `multicall` of `setText` per name;
  - queued in `ens_jobs`, with one transaction in flight at a time;
  - write-ahead: the worker simulates the call, signs it locally, stores the hash and the signed
    bytes, broadcasts them, then reads the receipt.
- **Subname model:** Sepolia runs ENSv2 (spike S5). Records live on the parent's resolver, keyed by
  the DNS-encoded name, and resolve by wildcard through the Universal Resolver.
- **Live reads** (`apps/web/src/lib/ens.ts`, `apps/web/src/lib/ensClient.ts`):
  - the browser reads every record with viem's `getEnsText` through Sepolia's Universal Resolver,
    and again every minute;
  - `/shark` shows all of the Shark's records, and players see badges built from their own
    records;
  - the viem reader loads only when a page needs it.

## Prize mapping

The prize names come from PRP §2. Check the exact wording on the event's prize page before
submitting.

| Prize | What it asks for | Where it is in Shark Bluff |
|---|---|---|
| **Hedera: "Most Profitable Agent"** | An agent with its own Hedera account that earns on-chain and logs its decisions | The Shark: its own account, its own fees, a live marked-to-market PnL, and every decision on HCS (`shark_plan_commit`, `shark_action`, `rumor`, `shark_plan_reveal`), with plans committed before it acts. It is built on HTS custom fees, freeze, fee-schedule updates, atomic transfers and HCS ([feature map](#hedera-feature-map)). |
| **ENS: "AI agents with ENSv2"** | AI agents with ENS names and live records; no hard-coded values | `shark.<parent>` with its role, Hedera account, PnL records and ENSIP-26 agent records; `<handle>.<parent>` for every player, with badges. ENSv2 on Sepolia, every value read live with viem ([ENS](#ens-sepolia)). |
| **Finalist judging** | A judge plays within about 10 s, with no wallet | A custodial testnet account is created and funded at join. A real join through the server took 2.4 s on testnet (`pnpm check:core-loop`). |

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
3. `pnpm run setup`: creates HOUSE, POT, SHARK, DESK (the sell desk), the DIAM token and the HCS
   topic and writes them to `.env.local` (the server signs as POT for payouts, so it needs
   `POT_KEY` too; it needs only `DESK_ID`, not `DESK_KEY`). It is idempotent and never prints
   keys.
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
   real server: a lock and its unfreeze, payouts, the cash-out window and the Verify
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
| `pnpm build` | Production build of the web app |
| `pnpm run setup` | Creates the testnet accounts, token and topic; writes `.env.local` |
| `pnpm spike:s1` … `pnpm spike:s6` | Phase 0 spikes |
| `pnpm db:migrate` / `pnpm db:check` | Apply migrations / check the database |
| `pnpm check:core-loop` | Phase 1 testnet check: join, buy, sell through the real server |
| `pnpm e2e` | A fast testnet round with bots, locks, payouts, the cash-out window and ENS writes |
| `pnpm ens:setup` | Writes `shark.<parent>`'s base and ENSIP-26 records on Sepolia |
| `pnpm check:llm` | Live check of the LLM Shark (3 paid API calls) |

## Known limitations

- **What has run on a live network (2026-12-06):**
  - testnet setup and spikes S1–S4 and S6 ([docs/evidence.md](docs/evidence.md));
  - S5's Sepolia read path (two reads);
  - the database checks (`pnpm db:migrate`, `pnpm db:check`), `pnpm check:core-loop`, and a
    full round with bots (`pnpm e2e`);
  - not yet: S5's write path, `pnpm ens:setup` and the deployment.
- **The sell desk (VERIFY S1, a change from PRP §4.2):**
  - Hedera exempts the token's treasury from custom fees even as a receiver, so a sell to HOUSE
    paid no exit tax. Neither of the PRP's fallbacks covers this.
  - On the owner's decision, sells and Shark dumps send their DIAM to DESK, a plain account, and
    the network takes the 20% tax from DESK's credit. S1, S3 and S4 pass with it.
  - DESK's DIAM counts as the house's inventory, and nothing sweeps it back to HOUSE.
  - Every sell still checks the record and logs `taxMismatch` in the ledger if the network
    assessed something else.
- **Custodial testnet accounts:** the server holds player keys (encrypted). Testnet only, no real
  funds.
- **Trades run one at a time** (one server instance), so each is priced on the latest supply.
  Expect a few seconds per trade while Hedera reaches consensus.
- **Rounds start by admin.**
- **ENS writes follow S5's ENSv2 model** (records on the parent's resolver, resolved by wildcard
  through the Universal Resolver). This is unproven on Sepolia:
  - if the parent owner lacks `ROLE_SET_TEXT` on that resolver, every write fails its simulation
    (no gas spent);
  - the names then stay pending until the owner picks another ENSv2 subname model;
  - the ENSIP-26 agent keys are a draft standard.
- **The LLM Shark has only been tested against fake providers.** Every model output goes through
  the same schema and limits as the scripted Shark, and invalid output becomes a wait. Rumors
  also pass an LLM self-check. The model's own reasons for waiting stay off HCS, so its plan stays
  secret.
- **Netlify's proxy may cut the SSE stream now and then.** The page reconnects by itself and gets
  the full state again.
- **The scripted Shark is the default;** `SHARK_MODE=llm` is optional. At round start the Shark is
  topped up to `SHARK_START_TOKENS` / `SHARK_START_HBAR`, not given a fresh grant every round.
- **A crash needs more than the Shark's own selling with the PRP defaults.** The Shark alone can
  move the price at most about 7.8% inside the 60 s crash window (10% of its DIAM per 20 s tick,
  20% tax), just under `CRASH_DROP_PCT=8`. For demo rounds, `CRASH_DROP_PCT=6` or
  `SHARK_TICK_SECONDS=10` makes a crash likely.
- **Locks use the PRP's fallback for VERIFY S2.** Testnet refuses to schedule a
  `TokenUnfreeze` (`SCHEDULED_TRANSACTION_NOT_IN_WHITELIST`).
  - The server still tries to schedule one first, which costs HOUSE one failed transaction per
    lock.
  - Then the server unfreezes the account at the lock's end and posts `unlock` to HCS with that
    transaction ID. The lock panel says so.
  - An admin ending a round early unfreezes open locks at once.
- **Payouts go out in batches** of `PAYOUT_BATCH_SIZE` (9) recipients per POT transfer. VERIFY S6
  measured the limit at 10 entries per transfer (one debit plus nine credits). POT pays the fees
  from its own HBAR (`SETUP_POT_HBAR`).
- **The cash-out window affects every DIAM transfer,** because clearing the exit tax does. So
  during the window:
  - only sells are open, and the Shark and the bots sit out;
  - no new round can start until the tax is restored.

  A server restart during the window restores the tax on its next tick once the window has passed.
- **The Shark's HBAR comes from the mirror node,** a few seconds behind consensus, because the
  network no longer answers `AccountBalanceQuery`. Its PnL can miss a trade made in the last
  few seconds. Before this fix, round 1 over-funded the Shark by 20 HBAR, so round 1's recorded
  PnL is off by 20 HBAR ([docs/evidence.md](docs/evidence.md)).
- **Bots share the pot like players;** set `PAYOUT_TO_BOTS=false` to pay people only.
- **Loyal-holder tips live in server memory:** a restart drops open tips. The plans stay committed
  on HCS and are still revealed.
- **The mirror reconciliation (every 10 s) checks player accounts only.** HOUSE, POT and SHARK
  balances come from the server's own receipts.
- **One server instance:** the trade queue, timers, tips, the Shark's state and the ENS worker live
  in memory.

## AI usage

ETHGlobal asks each project to say where and how AI tools were used.

- **Code, tests and docs:** written by Claude Code, Anthropic's coding agent, running the Claude
  Opus 5.5 model. It worked one phase at a time from the spec, directed by the owner. This covers:
  - everything in `apps/`, `packages/`, `scripts/` and `supabase/migrations/`;
  - this README;
  - everything in `docs/`: the phase reports, the evidence log, the demo script and the
    submission checklist.

  The owner set the phases and made the decisions recorded in the reports, and made every commit.
- **Spec:** the owner provided `PRP-shark-bluff.md` and `AGENTS.md`. Before their first commit,
  Claude Code edited both at the owner's request: it switched the database from SQLite to
  Supabase Postgres and added the matching security and migration rules. _Owner: before
  submitting, add how you wrote the spec, any code you wrote or changed yourself, and any other
  AI tool you used._
- **Inside the game:**
  - the optional LLM Shark (`SHARK_MODE=llm`, `apps/server/src/shark/llm/`) asks Claude Opus 5.5,
    or an OpenAI model, for the Shark's next move;
  - the default scripted Shark (`apps/server/src/shark/scripted.ts`) and the bots
    (`apps/server/src/bots/`) use no AI.
- **Assets:** the repository has no images, audio or video. The UI uses text, emoji and Tailwind
  styles.

---

Built during ETHGlobal Agentic Markets.
