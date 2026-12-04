# PRP: Shark Bluff — hold-to-earn game vs. an AI "Shark" (Hedera testnet)

## 0. Read first: how to work this PRP

- You are building a hackathon entry for **ETHGlobal Agentic Markets** (async). The owner reports the submission deadline as **Sun Dec 6, 2026, 17:00 UTC (12:00 ET)** and is confirming it on the dashboard. Be submittable by **Sat night**.
- Work in the phases in §11. **After each phase, STOP and report** using the format in §12. Do not start the next phase until the owner says "go".
- Write all code fresh in this repo during the event. Open-source libraries are fine; do not copy code from other projects.
- **Testnet only.** No real funds. Never log, print or commit a private key.
- Commit at the end of each phase. In commit messages, use **single quotes** for any quoted text, never double quotes.
- Items marked **VERIFY** are assumptions about Hedera/ENS behavior. Prove each one on testnet in Phase 0 and record the transaction IDs. If a VERIFY fails, use its listed fallback, and note it in the phase report and the README.
- If this PRP is ambiguous, pick the simplest reading that satisfies §3, note it under "Deviations" in your report, and keep going.

## 1. Goal

Name: **Shark Bluff**. Tagline: 'The shark bluffs. Hold, and the sellers pay you.'

A web game where players earn more the longer they hold a token, while an AI agent, **the Shark**, tries to scare them into selling. Sellers pay a 20% exit tax into a pot. At round end, the pot is split among holders by points. Every material action is on Hedera testnet and verifiable on Hashscan. The Shark and players have ENS names on Sepolia whose records show their live stats.

## 2. Why (who judges it, and what they need to see)

Target prizes (the owner will confirm exact wording on the event's prize page):
- **Hedera — "Most Profitable Agent"**: the Shark is an agent with its own Hedera account that earns from players who panic-sell to it, pays its own HCS fees, and logs every decision to HCS.
- **ENS — "AI agents with ENSv2"**: the Shark and players get ENS names with live reputation records. ENS judges have rejected hard-coded demos before: every ENS value shown in the UI must be read live, never hard-coded.
- **Finalist judging**: a judge must be able to play within ~10 seconds, with no wallet.

## 3. Success criteria (what "done" means)

1. A judge enters a handle and is playing within ~10 s: the server creates and funds a custodial testnet account for them.
2. A **10-minute fast round** runs end to end with bots and the Shark: buys, taxed sells, at least one Shark-caused crash, a rumor, a buyout offer, a lock with a scheduled unlock, snapshot hits, survivor bonuses, payouts and the cash-out window.
3. Every material action shows a Hashscan link. The Verify page recomputes the commit/reveal hashes in the browser.
4. `shark.<parent>` resolves on Sepolia with live stats; player subnames show their badges.
5. The README covers setup, architecture, a Hedera feature map with real tx IDs, ENS names and the prize mapping.

## 4. Game rules (the source of truth)

All numbers are config values (§13 defaults). "Fast mode" scales time-based values to `ROUND_SECONDS`.

### 4.1 Token and market
- One HTS fungible token: name `Diamond`, symbol `DIAM`, decimals `2`, finite supply `10,000,000.00`, all minted to **HOUSE** (treasury).
- The HOUSE is the market maker on a linear bonding curve. With `s` = circulating supply in whole tokens (`TOTAL − HOUSE balance`; tokens held by POT count as circulating):
  - Price: `p(s) = P0 + K·s` (HBAR per token).
  - Cost to buy `Δ` tokens: `C = P0·Δ + K·(s·Δ + Δ²/2)`.
  - Tokens for `X` HBAR: `Δ = (−a + sqrt(a² + 2·K·X)) / K`, where `a = P0 + K·s`.
  - Refund when HOUSE receives `R` tokens: `Ref = P0·R + K·(s·R − R²/2)`.
- Settle HBAR in integer tinybars (1 HBAR = 1e8). Round **down** amounts paid to players and **up** amounts charged to them.
- Every buy and sell is **one atomic `TransferTransaction`** carrying both the HBAR leg and the token leg, signed by both parties. HOUSE pays network fees for player trades.

### 4.2 Exit tax
- The token carries a **custom fractional fee of 20%** (numerator 1, denominator 5, `netOfTransfers = false`), collected by **POT**. The network takes the fee out of every token transfer the player sends.
- A player selling `N` tokens: POT receives `0.2·N`, HOUSE receives `0.8·N`, and the player is refunded `Ref(R = 0.8·N)`.
- **VERIFY (S1):** transfers sent by HOUSE (buys, setup) and POT (payouts) are **not** taxed; transfers sent by players **are**. Fallbacks, in order:
  1. Add HOUSE as the collector of a second, negligible fee (e.g. a fixed fee of 1 token unit) and set `allCollectorsAreExempt = true` on the fee schedule.
  2. If still taxed, make HOUSE the collector of the 20% fee, track POT as a ledger sub-balance of HOUSE, and state this honestly in the README.

### 4.3 Points and streaks
- A player's points accrue continuously: `points += balance_tokens × multiplier × seconds`.
- The streak multiplier depends on time since the streak started, as a fraction of `ROUND_SECONDS`:
  - `< 0.10` → 1.0
  - `≥ 0.10` → 1.5
  - `≥ 0.30` → 2.0
  - `≥ 0.60` → 3.0
- Locked balance (§4.5) is also multiplied by its lock multiplier. The total multiplier is capped at `6.0`.
- Settle accrual lazily: on every balance change, tier boundary, snapshot or round end, plus on read. The client animates a 1 s ticker locally.
- Receiving tokens does not reset a streak.

### 4.4 Forfeit on outflow
- **Any** outflow of DIAM by a player (a sell, accepting a Shark offer, any transfer) resets the streak to now and forfeits unpaid points:
  - `FORFEIT_MODE = all` (default): unpaid points go to 0.
  - `FORFEIT_MODE = proportional`: unpaid points × `(1 − sent / balance_before)`.
- Show the exact cost before confirming. The sell modal must read: `Sell now and lose {points} pts and pay {tax} DIAM tax to the pot.`

### 4.5 Voluntary locks (implemented as a network freeze)
- Tiers S / M / L: duration 5% / 15% / 30% of `ROUND_SECONDS` in fast mode, 1 h / 6 h / 24 h in live mode. Multipliers are 1.5 / 2.0 / 3.0. A lock must end at least `CASHOUT_BUFFER` seconds before round end, or it is refused.
- Locking calls `TokenFreezeTransaction` on the player's DIAM relationship (HOUSE holds the freeze key). A frozen account can neither send nor receive DIAM, which is the point: they truly cannot panic-sell.
- When locking, create a **scheduled `TokenUnfreezeTransaction`** set to execute at the lock end (long-term scheduled transaction, `waitForExpiry = true`), and show its schedule ID and Hashscan link.
- **VERIFY (S2):** `TokenUnfreeze` can be scheduled, and long-term scheduling is enabled on testnet. **Fallback:** a server timer unfreezes at lock end and posts an `unlock` message to HCS with the transaction ID.

### 4.6 Surprise snapshots
- At round start, draw `SNAPSHOT_COUNT` times uniformly in `[0.05, 0.95] × ROUND_SECONDS`. Commit `sha256(canonicalJSON({roundId, times, salt}))` to HCS, with a 32-byte random hex salt.
- At each snapshot, every player holding ≥ `MIN_HOLD` gets `balance × SNAPSHOT_BONUS_SECONDS` points. Post a `snapshot_hit` message (time and holder count) to HCS.
- At round end, post the reveal JSON to HCS. The Verify page recomputes the hash in the browser.
- The UI shows: `Next snapshot: hidden — commit {first 10 hex chars}…`.

### 4.7 Survivor bonus
- **Crash:** the price drops ≥ `CRASH_DROP_PCT` below the max of the trailing `CRASH_LOOKBACK_SECONDS`, from any cause. Only one crash is open at a time, with a cooldown of `CRASH_COOLDOWN_SECONDS` between them.
- The crash opens a window of `SURVIVOR_WINDOW_SECONDS`. When it closes, each player who held ≥ `MIN_HOLD` at crash start and had **no outflow during the window** gets `balance × SURVIVOR_BONUS_SECONDS` points, and their `crashes_survived` count goes up by 1.
- Post `crash_start` and `crash_end` to HCS.

### 4.8 Tips for loyal holders
- Before the Shark runs a dump or offer sequence, it creates a **plan** (§6). The plan's hash is committed to HCS **before** the actions execute and revealed after the plan's horizon.
- When a planned action executes, players whose current streak multiplier is ≥ 2.0 receive the plan's intent over SSE: `Shark shakeout — it plans to buy back within ~{n}s` or `Shark real exit`. Everyone else receives nothing.
- Because each plan was committed before acting, the Verify page proves the tips were honest.

### 4.9 Round end, payout, cash-out
At `T_end`:
1. Stop accrual and compute final points.
2. Distribute POT's DIAM pro rata by final points, in integer token units; the remainder goes to the top scorer. Payout transfers are sent by POT. **VERIFY (S6):** the maximum transfer-list size; batch payouts to fit under it.
3. Clear the token's custom fees with `TokenFeeScheduleUpdateTransaction` (HOUSE holds the fee-schedule key). Open a **cash-out window** of `CASHOUT_SECONDS` in which players can sell to HOUSE with no tax.
4. When the window closes, restore the 20% fee for the next round.
5. Post `round_end` (pot size, a hash of the payouts plus their chunked details, Shark P&L), `snapshot_reveal` and any pending `shark_plan_reveal` messages to HCS.
6. Queue the ENS record updates (§7).

### 4.10 Bots
`BOT_COUNT` custodial bot players, clearly labeled "bot" in the UI, keep demo rounds lively. Personas:
- `paper`: sells on any 5% dip.
- `diamond`: never sells, takes an M lock early.
- `swing`: random buys and sells.
- `herd`: follows the majority of the last minute.

## 5. Hedera implementation

- **SDK:** the official Hedera JS SDK (`@hiero-ledger/sdk`, formerly `@hashgraph/sdk`). Pin the installed version.
- **Network:** testnet. Mirror node: `https://testnet.mirrornode.hedera.com/api/v1`. Links: `https://hashscan.io/testnet/...`.
- **Accounts** (ED25519 keys), created by `scripts/setup.ts` from `OPERATOR`:
  - `HOUSE` — treasury and market maker; admin, freeze and fee-schedule keys.
  - `POT` — fee collector and payout sender.
  - `SHARK` — the agent; pays its own fees.
  - One custodial account per player and per bot.
- **Custodial players:** on join, create the account with `START_HBAR` and `maxAutomaticTokenAssociations ≥ 1` (or associate DIAM explicitly). Encrypt keys at rest with AES-256-GCM using `ENCRYPTION_KEY`; keys never leave the server. `ENCRYPTION_KEY` lives only in the server environment, never in the database.
- **HCS:** one topic per deployment. All messages are JSON with a `type` field. Keep each message ≤ 1 KB where possible; the SDK chunks larger ones. Types:
  - `round_start` (params, token, snapshot commit)
  - `shark_plan_commit`, `shark_action`, `rumor`, `shark_plan_reveal`
  - `crash_start`, `crash_end`, `snapshot_hit`
  - `lock` (includes the schedule ID), `unlock`
  - `round_end`, `snapshot_reveal`
- **Source of truth:** the server's own transaction receipts. Every 10 s, reconcile against the mirror node per account, to catch any outflow not made through the server (apply forfeit if found). Expect the mirror node to lag consensus by a few seconds; never block the UI on it.
- **Fee payers:** HOUSE pays for player trades, locks and unlocks. SHARK pays for its own trades and its own HCS messages. OPERATOR pays for setup.

## 6. Shark agent

- **Inventory at round start:** HOUSE sends `SHARK_START_TOKENS`; OPERATOR funds `SHARK_START_HBAR`. `baseline = HBAR + tokens × p_start`. Live `PnL = HBAR_now + tokens_now × p_now − baseline`. It "beats the crowd" for a round if its PnL at the end is > 0.
- **Loop:** every `SHARK_TICK_SECONDS`, build a compact state summary: recent prices, circulating supply, pot size, holder counts by streak tier, recent outflows, its own inventory and PnL, time left, and its own last actions. Choose **one** tool. Validate the output against a schema (zod), clamp numeric arguments, and on invalid output choose `wait`.
- **Tools:**
  - `plan({intent: 'shakeout' | 'real_exit', horizonSeconds, note})` — commits the hash to HCS. Required before any `dump` or `offer` sequence; reveals automatically after the horizon.
  - `dump({tokens})` — sells to HOUSE (taxed like anyone). Max 10% of its tokens per tick.
  - `buy({hbar})` — max 10% of its HBAR per tick.
  - `rumor({text})` — ≤ 200 characters, shown with an `[in-game]` prefix. Rumors must be **fiction about this game only**: no real people, companies, tokens, projects or URLs; no harassment; no claims about the real world. Enforce with a pattern filter plus an LLM self-check; drop on failure.
  - `offer({player, tokens, priceHbarPerToken, ttlSeconds})` — at most 3 per player per round. The price may sit above market (that's the temptation). Accepting runs one atomic transfer: player DIAM → SHARK (taxed 20% to POT), SHARK HBAR → player.
  - `wait()`.
- **Modes:** `SHARK_MODE = scripted | llm`. Build **scripted first** and make it the default until LLM mode passes its tests. Scripted loop: plan a shakeout → dump 5–8% → rumor → offers to the top-streak players → buy back after the horizon.
- **LLM provider:** pluggable (`LLM_PROVIDER = anthropic | openai`) with tool calling.
- **UI:** label the Shark clearly as the game's adversary: a bluffing shark. Show its live PnL and a feed of its actions with Hashscan links.

## 7. ENS (Sepolia)

- **Parent name:** `ENS_PARENT_NAME` (suggested: `sharkbluff.eth`). The owner registers it on Sepolia before Phase 4; the server holds the parent owner's key (`ENS_OWNER_PRIVATE_KEY`) and Sepolia ETH.
- **VERIFY (S5):** whether the ENS prize requires ENSv2. If it does, use ENS's ENSv2 Sepolia contracts per their docs. Otherwise use current Sepolia ENS: `NameWrapper.setSubnodeRecord` for a wrapped parent, `ENSRegistry.setSubnodeRecord` for an unwrapped one, with the `PublicResolver`.
- **Subnames:**
  - `shark.<parent>`, created at setup.
  - `<handle>.<parent>` for each player, created asynchronously at join. Never block join on ENS. Normalize handles with ENS normalization and reject invalid ones.
- **Text records:**
  - Everyone: `description`, `url`, `com.sharkbluff.role` (`agent` | `player` | `bot`), `com.sharkbluff.hedera` (account ID).
  - Players: `com.sharkbluff.best_streak_seconds`, `com.sharkbluff.crashes_survived`, `com.sharkbluff.rounds_played`, `com.sharkbluff.top3_finishes`.
  - Shark: `com.sharkbluff.pnl_hbar_total`, `com.sharkbluff.rounds_beat_crowd`, `com.sharkbluff.rounds_lost`.
  - Optional: if ENS's docs define standard agent-record keys (one competing team uses ENSIP-26), also write those for the Shark.
- Update records at round end with one resolver `multicall` per name.
- The UI reads records **live** via viem (`getEnsText`) — never hard-coded.

## 8. Architecture and stack

Use exactly this layout (pnpm workspace):

```
shark-bluff/
├── AGENTS.md                 # process rules (phases, stop-and-report, tests, commits)
├── PRP-shark-bluff.md        # this spec
├── README.md
├── package.json              # root scripts: dev, build, test, setup, spike:s1..s6, e2e
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .env.example              # placeholders only (committed)
├── .gitignore                # .env* (except .env.example), data/, *.db
├── apps/
│   ├── web/                  # Vite + React + TS + Tailwind → Netlify (VITE_API_URL)
│   │   ├── netlify.toml
│   │   ├── vite.config.ts
│   │   └── src/
│   │       ├── main.tsx
│   │       ├── App.tsx       # routes: /, /play, /verify/:roundId, /shark
│   │       ├── lib/          # api.ts, stream.ts (SSE store), ens.ts (live viem reads), hashscan.ts
│   │       ├── pages/        # Join, Play, Verify, SharkProfile
│   │       └── components/   # PriceChart, MyPanel, TradeBox (+ forfeit modal), LockButtons,
│   │                         # SharkFeed, OfferCard, TipBanner, Leaderboard, PotMeter, SnapshotBadge
│   └── server/               # Node 20 + Fastify + SSE + pg (Supabase Postgres) → Railway/Render/Fly (no volume)
│       ├── Dockerfile
│       └── src/
│           ├── index.ts      # boot: config, db, routes, loops
│           ├── config.ts     # env parsing (zod)
│           ├── db/           # pool.ts (pg Pool), migrate.ts, repos/ (one file per table)
│           ├── routes/       # join, trade (buy/sell + dryRun), lock, offers, state (+SSE), verify, admin
│           ├── game/         # round.ts (start/end/cash-out), accrual.ts, snapshots.ts,
│           │                 # crashes.ts (survivor), payouts.ts, bus.ts (events → SSE diffs)
│           ├── shark/        # loop.ts, summary.ts, tools.ts (zod + clamps), scripted.ts,
│           │                 # llm.ts (anthropic|openai), plans.ts (commit/reveal), rumorFilter.ts
│           ├── bots/         # personas.ts (paper, diamond, swing, herd), runner.ts
│           ├── chain/        # reconcile.ts (mirror node every 10 s), ensJobs.ts
│           └── security/     # crypto.ts (AES-256-GCM custodial keys), session.ts
├── packages/
│   ├── core/                 # pure game math + shared types — NO I/O
│   │   ├── src/              # curve, points, forfeit, locks, snapshots (canonical JSON + hash),
│   │   │                     # survivor, payout, offers, units (tinybars/token units/rounding), types
│   │   └── test/             # one test file per module, node:test under tsx
│   ├── hedera/src/           # client, accounts, token (fees + fee-schedule update),
│   │                         # transfers (atomic swaps, payout batching), freeze (+ scheduled unfreeze), hcs, mirror
│   └── ens/src/              # client (viem Sepolia), subnames, records (multicall setText), read
├── scripts/
│   ├── setup.ts              # accounts, token, topic → .env.local
│   ├── ens-setup.ts          # shark.<parent> + base records
│   ├── db-migrate.ts         # applies supabase/migrations to DATABASE_URL
│   ├── db-check.ts           # connection, TLS, BIGINT precision, migrations, schema privacy
│   ├── spikes/               # s1-fee-exemption, s2-freeze-schedule, s3-atomic-swap,
│   │                         # s4-fee-schedule, s5-ens-subname, s6-limits-and-accounts
│   └── e2e-testnet.ts        # 3-min round with bots; prints tx IDs
├── supabase/
│   └── migrations/           # versioned SQL migrations (<timestamp>_<name>.sql); schema 'sharkbluff'
└── docs/
    ├── reports/              # phase-0.md … phase-5.md (stop-and-report, verbatim output)
    ├── evidence.md           # tx/schedule/topic IDs + Hashscan links; feeds the README
    └── demo-script.md
```

- Dependency direction: `web → core` (types only); `server → core, hedera, ens`; `hedera` and `ens` import nothing internal. Game rules live in `core`; the server only orchestrates I/O.

- The server is the only signer, for HOUSE, POT, SHARK, bots and custodial players.
- Realtime: `GET /api/stream` (SSE) sends full state on connect, then diffs. Disable proxy buffering for SSE in deployment.
- Player auth: a random session token in an httpOnly cookie, mapped to the player ID.
- Database: Supabase Postgres, reached only by the Fastify server through a `pg` connection pool and a server-only `DATABASE_URL`. Use the direct connection if the server host has IPv6, otherwise the Supavisor session pooler (port 5432); not the transaction pooler, which is meant for serverless. Fastify keeps onboarding, sessions, game logic, Hedera signing, bots and SSE: no Supabase Auth, Realtime or Data API for app data. App tables live in the `sharkbluff` schema, which is not exposed through the Data API and has privileges revoked from `anon` and `authenticated`. The server needs no persistent volume.

## 9. API

```
POST /api/join                {handle}            -> {playerId, accountId, ensName}
GET  /api/state                                   -> full state
GET  /api/stream                                  -> SSE
POST /api/buy                 {hbar}
POST /api/sell                {tokens}            (response includes forfeit + tax preview if dryRun=true)
POST /api/lock                {tier: 'S'|'M'|'L'}
POST /api/offers/:id/accept
POST /api/offers/:id/decline
GET  /api/rounds/:id/verify                       -> commits, reveals, HCS messages, payouts
POST /api/admin/round/start   {seconds}           (ADMIN_TOKEN)
POST /api/admin/round/end                         (ADMIN_TOKEN)
POST /api/admin/bots          {count}             (ADMIN_TOKEN)
```

## 10. Data model (minimum; extend as needed)

Postgres (Supabase), schema `sharkbluff`, created only through migrations in `supabase/migrations/`. Token units, tinybars and `*_ms` timestamps are `BIGINT`; Node reads them as `bigint` and JSON carries them as decimal strings. Player creation and duplicate-request protection use transactions and unique constraints. A database transaction cannot make a Hedera operation atomic, so each on-chain operation keeps a durable operation ID and its Hedera transaction ID (persisted before submission), and is recovered when its outcome is uncertain.

- `players(id, handle, kind[human|bot], account_id, enc_key, ens_name, session_hash, created_at)`
- `rounds(id, status, start_ms, end_ms, params_json, snapshot_commit, snapshot_reveal_json)`
- `positions(player_id, round_id, token_units, frozen_until_ms, lock_tier, schedule_id)`
- `streaks(player_id, round_id, streak_start_ms, unpaid_points, last_settled_ms, best_streak_s, crashes_survived)`
- `ledger(id, ts_ms, tx_id, kind, player_id, token_units, tinybars, fee_units, json)`
  - `kind`: `buy | sell | offer_accept | lock | unlock | payout | shark_dump | shark_buy | fee_waive | fee_restore`
- `offers(id, round_id, player_id, tokens, price, expires_ms, status, tx_id)`
- `shark_plans(id, round_id, commit_hash, reveal_json, created_ms, revealed_ms)`
- `crashes(id, round_id, start_ms, end_ms, drop_pct, survivors)`
- `hcs(id, seq, type, json, consensus_ts)`
- `ens_jobs(id, name, records_json, status, tx_hash)`

## 11. Phases (time-boxed; stop and report after each)

**Phase 0 — Thu night (≤ 3 h). Scaffold and spikes.**
- Workspace scaffold, including the `pg` pool, the migration runner and `supabase/migrations/`.
- `scripts/setup.ts`: creates the accounts, token and topic, and writes `.env.local`.
- `scripts/spikes/` S1–S6. Each prints PASS/FAIL plus tx IDs:
  - **S1** fee exemption (§4.2)
  - **S2** freeze + scheduled unfreeze (§4.5)
  - **S3** atomic HBAR↔token swap signed by two parties
  - **S4** clearing and restoring the fee schedule
  - **S5** one ENS subname + text record written and read back
  - **S6** max transfer-list size, and the time/cost of creating a custodial account
- Accept: every spike has a PASS, or a chosen fallback that is documented.

**Phase 1 — Fri morning. Core loop.**
- `packages/core` math with tests (§12).
- Server: join, buy, sell, state, SSE, ledger, points, forfeit.
- Minimal UI: join, price chart, buy/sell with the forfeit modal, my panel (balance, streak, multiplier, points), leaderboard.

**Phase 2 — Fri afternoon. The Shark and events.**
- Shark in scripted mode: plans, dumps, rumors, offers with atomic acceptance.
- Crash detection and survivor bonus; snapshots with commit/reveal; bots.
- Shark feed and PnL in the UI.

**Phase 3 — Sat morning. Locks, tips, round end.**
- Locks (freeze + scheduled unfreeze) and tips for loyal holders.
- Round end: payout, fee waive, cash-out window, fee restore.
- Verify page that recomputes hashes in the browser.

**Phase 4 — Sat afternoon. ENS, LLM, deploy.**
- ENS setup, join-time subnames, round-end record updates and live reads.
- LLM Shark mode.
- Polish; deploy (web to Netlify, server to Railway/Render/Fly).
- Run one full fast round on the deployed stack and capture tx IDs.

**Phase 5 — Sun morning (≤ 3 h). Submission.**
- README, demo video script, submission checklist. Feature freeze.

**Stretch (only after Phase 4 is accepted):**
1. A player "autopilot" agent that holds or sells by the player's own rules.
2. An x402 "crash oracle" that sells Shark-plan tips to non-loyal players, settled on Hedera.
3. HashPack wallet connect as an alternative to custodial accounts.

## 12. Testing rules and the stop-and-report format

**Tests**
- Unit tests live in `packages/core`, using `node:test` or vitest, run under **tsx and importing the real modules**.
- Cover:
  - curve buy/sell closed forms against numeric integration
  - rounding direction
  - accrual across tier boundaries
  - the lock-multiplier cap
  - both forfeit modes
  - snapshot commit/reveal roundtrip
  - survivor eligibility
  - pro-rata payout with remainder
  - offer acceptance math with tax
- `scripts/e2e-testnet.ts` runs a 3-minute round with bots on testnet and prints tx IDs and a summary.
- Never delete or weaken an existing assertion to make a test pass.

**Report after each phase:**
1. Summary of what works.
2. Files changed.
3. Commands run, with the runner's **actual output pasted verbatim**. Don't predict or restate expected counts.
4. Testnet evidence: tx IDs, schedule IDs, the topic ID, Hashscan links.
5. Deviations from this PRP, and why.
6. Any claim that something doesn't exist or isn't referenced must include the search command and its output.
7. Risks and open questions; plan for the next phase.

## 13. Config defaults (env; fast-mode values)

| Key | Default |
|---|---|
| `ROUND_SECONDS` | 600 (live: 86400) |
| `P0` / `K` | 0.01 HBAR / 2e-7 HBAR |
| `TAX_NUM` / `TAX_DEN` | 1 / 5 |
| `START_HBAR` (players, bots) | 20 |
| `MIN_HOLD` | 10 DIAM |
| `FORFEIT_MODE` | all |
| `SNAPSHOT_COUNT` / `SNAPSHOT_BONUS_SECONDS` | 3 / 0.05 × ROUND_SECONDS |
| `CRASH_DROP_PCT` / `CRASH_LOOKBACK_SECONDS` / `CRASH_COOLDOWN_SECONDS` | 8 / 60 / 90 |
| `SURVIVOR_WINDOW_SECONDS` / `SURVIVOR_BONUS_SECONDS` | 60 / 0.05 × ROUND_SECONDS |
| `CASHOUT_SECONDS` / `CASHOUT_BUFFER` | 120 / 60 |
| `SHARK_START_TOKENS` / `SHARK_START_HBAR` / `SHARK_TICK_SECONDS` | 20000 / 200 / 20 |
| `SHARK_MODE` / `LLM_PROVIDER` | scripted / anthropic |
| `BOT_COUNT` | 8 |

**Secrets and endpoints:**
- Hedera: `HEDERA_NETWORK`, `OPERATOR_ID`, `OPERATOR_KEY`, `MIRROR_URL`. `setup.ts` writes `HOUSE_*`, `POT_*`, `SHARK_*`, `TOKEN_ID`, `HCS_TOPIC_ID`.
- LLM: `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`.
- ENS: `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME`, `ENS_OWNER_PRIVATE_KEY`.
- Server: `ENCRYPTION_KEY`, `ADMIN_TOKEN`, `PUBLIC_BASE_URL`.
- Database (server-only; never `VITE_`-prefixed): `DATABASE_URL`, `DATABASE_SSL` (`verify-full`), `DATABASE_CA_CERT` (path to Supabase's CA certificate), `DATABASE_POOL_MAX`.

## 14. README and submission checklist

**README sections**
- One-line pitch; how to play; architecture diagram (ASCII).
- **Hedera feature map** — a table of feature → file → example tx/schedule ID with Hashscan link. Features: HTS custom fee, freeze, scheduled unfreeze, fee-schedule update, atomic swaps, HCS commit/reveal, mirror-node reconciliation.
- **ENS section** — names, record keys, how the UI reads them live.
- Prize mapping table.
- Known limitations: custodial testnet accounts; any VERIFY fallbacks taken.
- "Built during ETHGlobal Agentic Markets."

**Submission**
- Public repo, deployed URL, demo video. Confirm the video length limit on the event page; aim for ≤ 3 min.

**Demo video beats**
1. Hook.
2. Join in 10 s.
3. Buy, and the streak ticking.
4. Shark crash + rumor + offer.
5. A loyal tip appears.
6. Lock → frozen, with the scheduled unlock on Hashscan.
7. Snapshot hit.
8. Round end: payouts + Verify page.
9. Shark's ENS profile.
10. Close.

## 15. Out of scope

Mainnet, real money, native mobile apps, multiple concurrent rounds, token governance, referrals, per-holder tax rates.

## 16. Owner prerequisites (not for Codex)

- A Hedera testnet operator account with HBAR.
- An ENS parent name registered on Sepolia, plus Sepolia ETH in the owner wallet.
- An LLM API key.
- A Supabase project, with its connection string, database password and CA certificate in the server environment (never pasted into chat).
- Netlify and Railway/Render/Fly projects.
- Confirm prize wording and the deadline on the event dashboard.
