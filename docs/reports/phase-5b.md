# Phase 5b report: first testnet runs and the sell desk

**Status:**

- The Hedera setup and spikes S1–S4 and S6 have run on testnet.
- S1 showed that sells to HOUSE paid no exit tax. On the owner's decision, sells now go to a sell
  desk, and S1, S3 and S4 pass with it.
- S2 uses the PRP's fallback.
- Still not run: the database, the ENS writes, a full round, and the deployment.

This is not a PRP phase. It covers the evidence runs the Phase 5 checklist asked for, and the code
change they forced. The full verbatim output of every command is in
[phase-5b-logs.md](phase-5b-logs.md).

## 1. Summary

**Setup (testnet, 2026-12-06):**

- The owner put `OPERATOR_ID` and `OPERATOR_KEY` in `.env.local`. The key is raw hex for an ECDSA
  account (the account's type comes from the public mirror node). The key parser needs the type
  for raw hex, so I set the one non-secret line `OPERATOR_KEY_TYPE=ecdsa`.
- `pnpm run setup` created:
  - HOUSE `0.0.11756677`;
  - POT `0.0.11756678`;
  - SHARK `0.0.11756679`;
  - the DIAM token `0.0.11756680`;
  - the HCS topic `0.0.11756682`.

  It also generated `ENCRYPTION_KEY` and `ADMIN_TOKEN` into `.env.local` without printing them.

**What the spikes showed:**

- **S1 (VERIFY) failed:** a player's sell to HOUSE paid no exit tax.
  - The fee is fractional with `netOfTransfers=false`, so Hedera charges it to the receiver, and
    HOUSE, the treasury, is exempt.
  - Buys, payouts and player-to-player transfers behaved as designed.
  - Neither PRP fallback applies: both make HOUSE more exempt, not less.
- **Two ad-hoc experiments** on throwaway tokens:
  - **S1x:** `netOfTransfers=true` doesn't help, because a transfer into the treasury is untaxed
    either way. Across S1 and S1x, a fee applied only when neither side was the treasury or the
    collector.
  - **S1d:** a sell to a separate desk account is taxed 1/5 to POT, also inside an atomic sell,
    and the desk's sweep back to HOUSE is untaxed.
- **S3 and S4:** atomic swaps, signatures and the fee-schedule clear/restore all worked. Both
  failed only on their tax checks, for S1's reason.
- **S2 (VERIFY):**
  - testnet refuses to schedule `TokenUnfreeze` (`SCHEDULED_TRANSACTION_NOT_IN_WHITELIST`);
  - the freeze works, and so does the PRP's fallback (the server unfreezes at the lock's end);
  - the server has always fallen back automatically.
- **S6 (VERIFY) passed:**
  - transfer lists hold 10 entries, so payout batches of 9 are right;
  - creating an account took a median of 774 ms and cost 1.0006 HBAR.

**The sell desk:** the owner chose it from three options. The others were an explicit tax leg on
each sell, or leaving sells untaxed.

- **Accounts:**
  - `pnpm run setup` now creates DESK, here `0.0.11756860`, and kept every other account;
  - the server needs only `DESK_ID`, because it never signs for the desk.
- **Transfers:**
  - player sells (including in the cash-out window) and Shark dumps send their DIAM to DESK;
  - HOUSE still pays the HBAR refund;
  - buys, the Shark's buys and its funding still come from HOUSE, and are untaxed as before.
- **Accounting:**
  - the gateway counts DESK's DIAM as house inventory, both in each transfer's result and in the
    boot balances;
  - so market accounting, the tax check (`taxMismatch`) and recovery work unchanged.
- **Fake gateway:** it now models the measured fee rule. A credit is taxed only when neither the
  sender nor that receiver is HOUSE or POT.
- **Tests:** two assertions were added, for a sell and for a Shark dump. They check that the DIAM
  lands at the desk net of tax and that HOUSE's DIAM doesn't change.
- **Spikes:** S1, S3 and S4 now sell to the desk. S1 also records two observations that don't
  count toward its verdict: a sell straight to HOUSE is untaxed, and the desk's sweep back to
  HOUSE is untaxed.
- **Results:** all tests pass, as do typecheck and build. On testnet, S1, S3 and S4 pass.

**Docs:**

- `docs/evidence.md`: 102 transactions, with what each run showed.
- `README.md`:
  - status, links, rules, architecture;
  - the Hedera feature map now has real transaction IDs for every spike-backed row;
  - prize table and Known limitations.
- `docs/demo-script.md`: beat 6 now shows the freeze and the server's unfreeze instead of a
  schedule.
- `docs/submission-checklist.md`: ticks and corrected form drafts.

## 2. Files changed

- **Server:**
  - `apps/server/src/config.ts`: `DESK_ID` (required with the other Hedera settings);
  - `apps/server/src/chain/gateway.ts`: `deskId`; HOUSE plus DESK in `houseUnits`;
  - `apps/server/src/game/trading.ts`: the sell and Shark-dump token legs go to the desk;
  - `apps/server/src/game/market.ts`: doc comments only.
- **Tests:**
  - `apps/server/test/support/fakeChain.ts`: the desk, and the measured fee rule;
  - `apps/server/test/api.test.ts` and `apps/server/test/phase2.test.ts`: one assertion block
    each, added. No assertion was removed or weakened.
- **Scripts:**
  - `scripts/setup.ts`: the DESK account;
  - `scripts/lib/hedera-env.ts` and `scripts/spikes/fixtures.ts`: the desk for spikes;
  - `scripts/spikes/s1-fee-exemption.ts`, `s3-atomic-swap.ts` and `s4-fee-schedule.ts`: sells to
    the desk.
- **Config:** `.env.example` gets the `DESK_ID`, `DESK_KEY` and `SETUP_DESK_HBAR` placeholders.
- **Docs:** `README.md`, `docs/evidence.md`, `docs/demo-script.md`,
  `docs/submission-checklist.md`, this report and `docs/reports/phase-5b-logs.md`.
- **Local only, not committed:** `.env.local`. Setup wrote the new accounts into it, and I set
  `OPERATOR_KEY_TYPE=ecdsa`.

## 3. Commands run

The complete output of each command is in [phase-5b-logs.md](phase-5b-logs.md). Here are the
exit codes and the verbatim result lines.

| Command | Exit | Result line (verbatim) |
|---|---|---|
| `pnpm run setup` | 0 | `PASS: setup complete; .env.local updated (secrets not printed)` |
| `pnpm spike:s1` | 1 | `=== S1 RESULT: FAIL (player transfers were not taxed as designed: owner decision needed)` |
| `pnpm spike:s3` | 1 | `=== S3 RESULT: FAIL (atomic two-party swaps work)` |
| `pnpm spike:s4` | 1 | `=== S4 RESULT: FAIL (fee schedule cleared and restored)` |
| `pnpm spike:s2` | 0 | `=== S2 RESULT: PASS (FALLBACK required: scheduling TokenUnfreeze failed with SCHEDULED_TRANSACTION_NOT_IN_WHITELIST; use a server timer)` |
| `pnpm spike:s6` | 0 | `=== S6 RESULT: PASS (payout batches of <= 9 recipients per POT transfer; account creation median 774 ms)` |
| S1x experiment | 1 | `=== S1x RESULT: FAIL (netOfTransfers=true charges the sender; see the checks above)` |
| S1d experiment | 1 | `=== S1d RESULT: FAIL (see the checks above)` |
| `pnpm run setup` (again) | 0 | `PASS: setup complete; .env.local updated (secrets not printed)` |
| `pnpm spike:s1` (desk) | 0 | `=== S1 RESULT: PASS (the sell-desk design holds, no fallback needed)` |
| `pnpm spike:s3` (desk) | 0 | `=== S3 RESULT: PASS (atomic two-party swaps work)` |
| `pnpm spike:s4` (desk) | 0 | `=== S4 RESULT: PASS (fee schedule cleared and restored)` |
| `pnpm test` | 0 | the counter lines below |
| `pnpm typecheck` | 0 | every package `Done` (in the logs) |
| `pnpm build` | 0 | `✓ built in 352ms` |

**Notes on these results:**

- **S1x** "failed" because its check (b) was the question under test. The answer is "no".
- **S1d's last check (B1)** failed because the experiment sent more DIAM than P1 still held
  (`INSUFFICIENT_TOKEN_BALANCE`). It tested nothing.
- **S1x's first attempt** never started. tsx loaded the `.ts` file from the scratchpad as
  CommonJS, which has no top-level `await`. Nothing reached the network. It was renamed to
  `.mts` and rerun, and the rerun overwrote that first output, so it isn't in the logs.

`pnpm test` counter lines (verbatim):

```
packages/core test: ℹ tests 56
packages/core test: ℹ pass 56
packages/core test: ℹ fail 0
packages/hedera test: ℹ tests 18
packages/hedera test: ℹ pass 18
packages/hedera test: ℹ fail 0
packages/ens test: ℹ tests 5
packages/ens test: ℹ pass 5
packages/ens test: ℹ fail 0
apps/web test: ℹ tests 5
apps/web test: ℹ pass 5
apps/web test: ℹ fail 0
apps/server test: ℹ tests 93
apps/server test: ℹ pass 93
apps/server test: ℹ fail 0
ℹ tests 3
ℹ pass 3
ℹ fail 0
```

**The operator's balance.** Before setup, the operator's public account data showed
`'key_type': 'ECDSA_SECP256K1', 'balance_hbar': 1000.0`. After all the runs, the mirror showed:

```
0.0.11756281 288.3752 HBAR
0.0.11756677 82.7611 HBAR
0.0.11756678 10.6484 HBAR
0.0.11756679 20.0 HBAR
0.0.11756860 1.0 HBAR
```

A token creation costs 40.4283 HBAR (mirror `charged_tx_fee` for two `TOKENCREATION`
transactions), and an account creation 1.0006 HBAR. Every spike run creates a token. The 11 token
creations today account for about 445 of the 712 HBAR spent.

## 4. Testnet evidence

All 102 transactions, with Hashscan links, are in `docs/evidence.md`. The key ones:

| What | Transaction or entity |
|---|---|
| DIAM token, HCS topic | `0.0.11756680`, `0.0.11756682` |
| DESK (sell desk) | `0.0.11756860`, created by `0.0.11756281@1796532666.699452084` |
| Untaxed sell to HOUSE (the S1 problem) | `0.0.11756677@1796531707.812021606` |
| Sell to DESK, 10.00 of 50.00 taxed to POT | `0.0.11756677@1796532679.038885415` |
| Atomic sell to DESK with the HBAR refund, taxed inside the swap | `0.0.11756677@1796532691.667528238` |
| Fee schedule cleared / restored | `0.0.11756677@1796532699.477454761` / `0.0.11756677@1796532700.056521762` |
| Freeze / refused schedule / fallback unfreeze | `0.0.11756677@1796531831.583543671` / `0.0.11756677@1796531835.068318354` / `0.0.11756677@1796531880.322037234` |
| POT to 9 recipients / 10 recipients over the limit | `0.0.11756678@1796531901.680209374` / `0.0.11756678@1796531901.829696059` |

## 5. Schema changes

None. Nothing new in `supabase/migrations/`.

## 6. Deviations

1. **The sell desk changes PRP §4.2.**
   - The PRP has HOUSE receive 0.8·N of a sell; the desk receives it now.
   - The economics are unchanged: the player sends N, POT gets 0.2·N, and HOUSE pays the refund
     `Ref(R = 0.8·N)`.
   - The owner chose this after S1 failed with no applicable fallback.
   - I did not edit the PRP (AGENTS.md). Say if you want it updated.
2. **S2 uses the PRP's fallback.** The server still tries to schedule first, and pays for one
   failed transaction per lock.
3. **The feature freeze is broken** for this change, on the owner's decision.
4. **The fake gateway's fee model changed** to the rule measured on testnet. This makes the tests
   stricter: a sell sent to HOUSE would now fail every tax assertion.
5. **Nothing sweeps the desk back to HOUSE.** HOUSE holds nearly the whole supply, and the desk's
   DIAM already counts as house inventory.

## 7. Search receipts

**Nothing else sends sells to HOUSE.** These are the server's non-test uses of the house ID and
the market updates, before the change:

```
$ rg -n "houseId|actual\.houseUnits|applySell|applyBuy" apps/server/src --glob '!**/test/**'
apps/server/src/shark/service.ts:239:                { accountId: chain.houseId, amount: -units },
apps/server/src/shark/service.ts:281:    const chartPoint = units > 0n ? (this.d.market.applyBuy(units), this.d.market.pushPrice(now)) : undefined;
apps/server/src/game/trading.ts:163:      const houseId = this.d.chain!.houseId;
apps/server/src/game/trading.ts:182:            { accountId: houseId, amount: quote.costTinybars },
apps/server/src/game/trading.ts:185:            { accountId: houseId, amount: -quote.units },
apps/server/src/game/trading.ts:195:        body: await this.applyBuy({
apps/server/src/game/trading.ts:230:      const houseId = this.d.chain!.houseId;
apps/server/src/game/trading.ts:249:            { accountId: houseId, amount: -quote.refundTinybars },
apps/server/src/game/trading.ts:255:            { accountId: houseId, amount: units },
apps/server/src/game/trading.ts:264:        body: await this.applySell({
apps/server/src/game/trading.ts:280:  async applyBuy(f: BuyFill): Promise<TradeResult> {
apps/server/src/game/trading.ts:312:      this.d.market.applyBuy(f.units);
apps/server/src/game/trading.ts:319:  async applySell(f: SellFill): Promise<TradeResult> {
apps/server/src/game/trading.ts:360:      this.d.market.applySell(houseReceived, potReceived);
apps/server/src/game/trading.ts:390:            { accountId: chain.houseId, amount: -quote.refundTinybars },
apps/server/src/game/trading.ts:395:            { accountId: chain.houseId, amount: units },
apps/server/src/game/trading.ts:438:            { accountId: chain.houseId, amount: quote.costTinybars },
apps/server/src/game/trading.ts:441:            { accountId: chain.houseId, amount: -quote.units },
apps/server/src/game/trading.ts:490:        this.d.market.applySell(houseReceived, potReceived);
apps/server/src/game/trading.ts:493:        this.d.market.applyBuy(f.units);
apps/server/src/game/trading.ts:616:      this.d.market.applySell(0n, potReceived);
apps/server/src/chain/gateway.ts:77:  readonly houseId: string;
apps/server/src/chain/gateway.ts:164:  get houseId() {
apps/server/src/chain/gateway.ts:215:        houseUnits: tokenDelta(result.record, token, this.houseId),
apps/server/src/chain/gateway.ts:254:      payerId: this.houseId,
apps/server/src/chain/gateway.ts:293:    const [houseUnits, potUnits, sharkUnits] = await Promise.all([read(this.houseId), read(this.potId), read(this.sharkId)]);
apps/server/src/game/market.ts:55:  applyBuy(units: bigint): void {
apps/server/src/game/market.ts:59:  applySell(houseReceivedUnits: bigint, potReceivedUnits: bigint): void {
apps/server/src/game/recovery.ts:103:          this.trades.applyBuy({
apps/server/src/game/recovery.ts:114:          this.trades.applySell({
```

The only credits of DIAM to HOUSE were `trading.ts:255` (player sell) and `trading.ts:395` (Shark
dump), and both now go to the desk. The other HOUSE legs are debits:

- buys at 185 and 441;
- the Shark's funding in `service.ts:239`;
- refunds paid in HBAR at 249 and 390.

The market and recovery read `houseUnits`, which the gateway now computes as HOUSE plus DESK.

**The scripts go through the server:**

```
$ rg -n "houseId|HOUSE_ID|house\b" scripts/e2e-testnet.ts scripts/check-core-loop.ts
(no output)
$ rg -n "externalTransfer\(" apps/server/test
apps/server/test/phase3.test.ts:446:  const txId = chain.externalTransfer(carol.accountId, alice.accountId, 100n);
```

The only external transfer in the tests is player to player, which stays taxed.

**`pnpm e2e` won't fail because of the S2 fallback.** It only observes the schedule:

```
$ rg -n -i "schedul|unlockMode|timer" scripts/e2e-testnet.ts | head -20
5:// buys, takes an S lock (freeze + scheduled unfreeze), and sells tax-free in
99:      // 3) An S lock: freeze + long-term scheduled unfreeze (VERIFY S2).
104:      s.observe('the unfreeze is scheduled on Hedera (S2)', locked.unlockMode === 'scheduled', locked.scheduleUrl ?? 'server-timer fallback');
105:      if (locked.scheduleUrl) s.link('schedule', locked.scheduleUrl);
133:      s.observe('the network ran the scheduled unfreeze (S2)', unlock?.mode === 'scheduled', unlock?.mode ?? 'none');
167:      // Every transaction this run created, plus the unfreezes the network ran from schedules.
173:      const { rows: scheduled } = await pool.query<{ tx_id: string }>(
174:        `select tx_id from sharkbluff.ledger where kind = 'unlock' and tx_id like '%?scheduled' and json->>'mode' = 'scheduled' and ts_ms >= $1`,
177:      for (const row of scheduled) s.tx('scheduled unfreeze (run by the network)', { txId: row.tx_id, status: 'SUCCESS', stage: 'consensus' });
```

Lines 104 and 133 are `s.observe`, which never fails a run. The rest are comments, an optional
link and the listing of scheduled transactions.

**The `unlock` HCS message carries the unfreeze transaction's ID,** which the demo script relies
on:

```
$ rg -n "'unlock'" -A6 apps/server/src/game/locks.ts | head -24
298:      kind: 'unlock',
299-      playerId: player.id,
300-      txId,
301-      requestId: null,
302-      request: { mode: 'timer', untilMs: String(until) },
303-      nowMs,
304-    });
--
335:          kind: 'unlock',
336-          playerId: f.playerId,
337-          tokenUnits: 0n,
338-          tinybars: 0n,
339-          feeUnits: 0n,
340-          json: { mode: f.mode, scheduleId: position?.schedule_id ?? null },
341-        });
--
352:      'unlock',
353-      {
354-        roundId: p?.round_id?.toString() ?? null,
355-        player: player?.handle ?? null,
356-        accountId: player?.account_id ?? null,
357-        mode: f.mode,
358-        txId: f.txId,
```

**No secrets in the logs file.** I scanned the logs for key and credential patterns before
publishing them:

```
$ grep -l -E "302e0201|3030020100|BEGIN .*PRIVATE|sk-ant|postgres(ql)?://" run-*.txt run2-*.txt desk-*.txt s1-*.mts || echo "no key-like or credential-like content in the logs"
no key-like or credential-like content in the logs
```

## 8. Risks, open questions, next steps

**Testnet HBAR is now the tightest constraint.** The operator has 288 HBAR.

- **What a round costs:**
  - each join costs about 21 HBAR (`START_HBAR` 20 plus the fee);
  - at round start the Shark is topped up to `SHARK_START_HBAR` (200) from OPERATOR, about
    180 HBAR now;
  - eight bots and that top-up come to about 348 HBAR, more than is left.
- **Before `pnpm e2e` or a demo round,** either top up the operator from the Hedera portal's
  faucet, or lower the settings, for example `START_HBAR=10`, `SHARK_START_HBAR=60` and
  `BOT_COUNT=4`.
- **Judges' joins** draw from the same balance.
- **No more spike reruns:** each costs about 45 HBAR, so I won't rerun them without asking.

**Other risks:**

- **ENS** is still unproven: S5's write path and the `ROLE_SET_TEXT` question.
- **A failed transaction per lock:** the server still tries to schedule each unfreeze, so each
  lock costs HOUSE a failed transaction, and the notice says "Scheduling failed". A config switch
  to skip the attempt would take about 20 minutes, if you want it.
- **Untested end to end:** the desk has only been proven by spikes. `pnpm e2e` is the first
  end-to-end test through the server.

**Open questions:**

1. Should I update PRP §4.2 for the sell desk?
2. Should the server skip the schedule attempt on testnet?
3. Which settings should demo rounds use, given the HBAR budget?

**Next, in order:**

1. Fill in the Supabase settings in `.env.local` (`DATABASE_URL` and the CA certificate). Then I
   run `pnpm db:migrate`, `pnpm db:check`, `pnpm check:core-loop` and `pnpm e2e`. That needs
   enough testnet HBAR first.
2. Fill in the ENS settings (`SEPOLIA_RPC_URL`, `ENS_OWNER_PRIVATE_KEY`, with Sepolia ETH). Then
   `pnpm spike:s5` and `pnpm ens:setup`.
3. Deploy, then record the video and submit (`docs/submission-checklist.md`).

## Addendum: the database, the core loop and a full round (later on 2026-12-06)

The owner filled in the Supabase and Sepolia settings. Full masked outputs are at the end of
[phase-5b-logs.md](phase-5b-logs.md).

| Command | Exit | Result |
|---|---|---|
| `pnpm db:migrate`, direct connection | 1 | `FAIL: getaddrinfo ENOTFOUND db.qqrbjqcxdxyzjgdzsiwf.supabase.co`. The host is IPv6-only, so the owner switched to the session pooler |
| `pnpm db:migrate`, session pooler | 0 | `PASS: 5 applied, 0 already applied` |
| `pnpm db:check` | 0 | every check `PASS`, including verified TLS 1.3, Postgres 17.12, and the schema closed to `anon`/`authenticated`/`service_role` and to the Data API |
| `pnpm spike:s5` | 1 | HTTP 401 from the Sepolia RPC: `SEPOLIA_RPC_URL` has no token path. `sharkbluff.eth` has no resolver on Sepolia (not registered) |
| `pnpm check:core-loop` | 0 | `=== P1 RESULT: PASS (join 2384 ms; buy and sell settled on testnet)`, with the sell's 7.13 DIAM tax paid to POT as predicted |
| round 1 settlement (ad-hoc) | 0 | `no open round: settled, cash-out window closed`; `exit tax on DIAM: in force` |
| `START_HBAR=10 E2E_BOTS=4 pnpm e2e` | 1 | every Hedera check passed; it stopped at the ENS read-back (HTTP 401) |

**Two fixes, both after the feature freeze:**

1. **The Shark's HBAR comes from the mirror node.**
   - Hedera no longer answers `AccountBalanceQuery`, so the server read the Shark as having 0
     HBAR. Round 1's start then topped it up with the full 200 HBAR instead of 180.
   - `packages/hedera/src/mirror.ts` gains `mirrorHbarBalance`, with a unit test.
   - `apps/server/src/chain/gateway.ts` uses it, and the dead `hbarBalance` helper is removed.
   - Checked live: it read 22,000,000,000 tinybars for the Shark.
2. **`apps/server/src/index.ts` resolves a relative `DATABASE_CA_CERT`** against the repository
   root. Under `pnpm dev` the server runs in `apps/server`, so `./certs/supabase-ca.crt` was not
   found.

**Owner's local settings:** I added the `0x` prefix to `ENS_OWNER_PRIVATE_KEY` in `.env.local`.
MetaMask exports keys without it, and the config requires it. No other value changed.

**After these fixes:** all tests pass (hedera now has 19), as do typecheck, build and the docs
check. Evidence: 154 transactions in `docs/evidence.md`.

**Results worth knowing:**

- In e2e's 3-minute round the Shark lost 28.63 HBAR. Its dumps are taxed 20% like anyone's, which
  filled a 1,400.85 DIAM pot for 5 holders.
- Round 1's recorded Shark PnL is off by the 20 HBAR over-funding.
- OPERATOR's balance must now cover the joins during judging.

**Still open:**

- ENS needs the full QuickNode URL with its token, and `sharkbluff.eth` registered on Sepolia
  with wallet `0xaD609fDFEa6D40c9F3EDc24748a6E048Af36a349`, which holds 0.397 Sepolia ETH.
  Otherwise, go Hedera-only.
- The deployment, the video and the form.

