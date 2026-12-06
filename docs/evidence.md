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

## Testnet runs (2026-12-06, UTC)

Operator: `0.0.11756281` (ECDSA). Created by `pnpm run setup`:

- HOUSE (treasury and market maker): [`0.0.11756677`](https://hashscan.io/testnet/account/0.0.11756677)
- POT (fee collector, payouts): [`0.0.11756678`](https://hashscan.io/testnet/account/0.0.11756678)
- SHARK: [`0.0.11756679`](https://hashscan.io/testnet/account/0.0.11756679)
- DIAM token: [`0.0.11756680`](https://hashscan.io/testnet/token/0.0.11756680)
- HCS topic: [`0.0.11756682`](https://hashscan.io/testnet/topic/0.0.11756682)

### What the runs showed

- **S1 (VERIFY) failed, and neither PRP fallback fits.**
  - The production fee is fractional 1/5 to POT with `netOfTransfers=false`. Hedera charges that
    fee to the receiver, and the treasury is exempt, so a player's sell to HOUSE paid no tax.
  - Buys from HOUSE and payouts from POT were untaxed, as designed. Transfers between players were
    taxed.
  - Experiment S1x showed that `netOfTransfers=true` doesn't help: a transfer into the treasury is
    untaxed either way. Across all 12 transfers in S1 and S1x, a fee applied only when neither
    side was the treasury or the fee collector.
  - Experiment S1d showed a fix. A sell to a separate desk account, which is neither the treasury
    nor a collector, is taxed 1/5 to POT, including in an atomic sell with an HBAR leg. The desk's
    sweep back to HOUSE is untaxed.
  - S1d's last transfer (B1, an explicit POT leg on a sell to HOUSE) failed with
    `INSUFFICIENT_TOKEN_BALANCE` because the experiment sent more than P1 still held. It tested
    nothing.
  - The owner chose the sell desk. `pnpm run setup` created DESK
    ([`0.0.11756860`](https://hashscan.io/testnet/account/0.0.11756860)), and S1, S3 and S4 pass
    with it (see "Sell desk" below).
- **S2 (VERIFY) failed, and the PRP fallback is used.**
  - Testnet refuses to schedule `TokenUnfreeze` (`SCHEDULED_TRANSACTION_NOT_IN_WHITELIST`).
  - The freeze itself works: a frozen account can neither send nor receive DIAM.
  - The fallback, where the server unfreezes at the lock's end, restored transfers. The server
    already falls back to it automatically.
- **S3:**
  - buys and sells settle both legs in one transaction;
  - a sell missing the player's signature fails as a whole, and so does a buy the player can't
    afford;
  - only the tax checks failed, for S1's reason.
- **S4:**
  - clearing and restoring the fee schedule both work, and nothing is taxed while it is cleared;
  - the "tax applies again after restore" check failed only because its test transfer goes to
    HOUSE (S1's reason).
- **S6 (VERIFY) passed:**
  - the transfer-list limit is 10 entries for both tokens and HBAR, so a POT payout batch holds at
    most 9 recipients, which is the current default;
  - creating an account took a median of 774 ms (min 719, max 1097) and cost 1.0006 HBAR in fees.
- **Not run yet:**
  - `pnpm db:migrate` and `pnpm db:check` (no `DATABASE_URL`);
  - S5's write path and `pnpm ens:setup` (no Sepolia settings);
  - `pnpm check:core-loop` and `pnpm e2e` (they need the database).

### `pnpm run setup`: PASS

5 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796531670.048138694`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531670.048138694) | SUCCESS | create HOUSE (100 HBAR) |
| [`0.0.11756281@1796531671.309493154`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531671.309493154) | SUCCESS | create POT (20 HBAR) |
| [`0.0.11756281@1796531673.182280740`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531673.182280740) | SUCCESS | create SHARK (20 HBAR) |
| [`0.0.11756281@1796531675.627604807`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531675.627604807) | SUCCESS | create DIAM token |
| [`0.0.11756281@1796531673.131991671`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531673.131991671) | SUCCESS | create HCS topic |

### `pnpm spike:s1`: FAIL

8 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796531699.274545285`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531699.274545285) | SUCCESS | create S1 spike token |
| [`0.0.11756281@1796531701.990919280`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531701.990919280) | SUCCESS | create player P1 |
| [`0.0.11756281@1796531704.985705198`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531704.985705198) | SUCCESS | create player P2 |
| [`0.0.11756677@1796531701.820513086`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531701.820513086) | SUCCESS | seed POT with 10.00 spike DIAM |
| [`0.0.11756677@1796531704.140021861`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531704.140021861) | SUCCESS | primary design: 20% to POT (a) HOUSE -> P1 100.00 (buy shape) |
| [`0.0.11756677@1796531707.812021606`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531707.812021606) | SUCCESS | primary design: 20% to POT (b) P1 -> HOUSE 50.00 (sell shape) |
| [`0.0.11756678@1796531705.086003112`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531705.086003112) | SUCCESS | primary design: 20% to POT (c) POT -> P1 1.00 (payout shape) |
| [`0.0.11756677@1796531708.442946381`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531708.442946381) | SUCCESS | primary design: 20% to POT (d) P1 -> P2 10.00 (player to player) |

### `pnpm spike:s2`: PASS, with the PRP fallback

9 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796531829.094484787`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531829.094484787) | SUCCESS | create S2 spike token |
| [`0.0.11756281@1796531830.466345693`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531830.466345693) | SUCCESS | create player P |
| [`0.0.11756677@1796531833.808707025`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531833.808707025) | SUCCESS | seed: HOUSE -> P 100.00 |
| [`0.0.11756677@1796531831.583543671`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531831.583543671) | SUCCESS | freeze P (HOUSE holds the freeze key) |
| [`0.0.11756677@1796531831.156077861`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531831.156077861) | ACCOUNT_FROZEN_FOR_TOKEN | P -> HOUSE while frozen |
| [`0.0.11756677@1796531834.145816454`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531834.145816454) | ACCOUNT_FROZEN_FOR_TOKEN | HOUSE -> P while frozen |
| [`0.0.11756677@1796531835.068318354`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531835.068318354) | SCHEDULED_TRANSACTION_NOT_IN_WHITELIST | schedule TokenUnfreeze for 2026-12-06T04:38:06.117Z |
| [`0.0.11756677@1796531880.322037234`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531880.322037234) | SUCCESS | fallback: TokenUnfreeze at lock end |
| [`0.0.11756677@1796531880.234926327`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531880.234926327) | SUCCESS | P -> HOUSE after timer unfreeze |

### `pnpm spike:s3`: FAIL (on the tax check only)

6 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796531710.979488806`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531710.979488806) | SUCCESS | create S3 spike token |
| [`0.0.11756281@1796531714.832130689`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531714.832130689) | SUCCESS | create player P |
| [`0.0.11756677@1796531715.291292604`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531715.291292604) | SUCCESS | buy: P 1 HBAR <-> HOUSE 10.00 DIAM |
| [`0.0.11756677@1796531714.551646908`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531714.551646908) | SUCCESS | sell: P 10.00 DIAM <-> HOUSE 0.5 HBAR |
| [`0.0.11756677@1796531714.877100408`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531714.877100408) | INVALID_SIGNATURE | sell without the player signature |
| [`0.0.11756677@1796531716.821393024`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531716.821393024) | INSUFFICIENT_ACCOUNT_BALANCE | buy that P cannot afford |

### `pnpm spike:s4`: FAIL (on the tax check only)

7 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796531722.433798883`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531722.433798883) | SUCCESS | create S4 spike token |
| [`0.0.11756281@1796531722.456905569`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531722.456905569) | SUCCESS | create player P |
| [`0.0.11756677@1796531725.543927921`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531725.543927921) | SUCCESS | seed: HOUSE -> P 100.00 |
| [`0.0.11756677@1796531726.847212170`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531726.847212170) | SUCCESS | clear the fee schedule (cash-out window opens) |
| [`0.0.11756677@1796531728.447755215`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531728.447755215) | SUCCESS | P -> HOUSE 10.00 during cash-out |
| [`0.0.11756677@1796531726.306737959`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531726.306737959) | SUCCESS | restore the exit tax (cash-out window closes) |
| [`0.0.11756677@1796531729.100408825`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531729.100408825) | SUCCESS | P -> HOUSE 10.00 after restore |

### `pnpm spike:s6`: PASS

22 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796531888.277150372`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531888.277150372) | SUCCESS | create account 1 (START_HBAR=20, maxAuto 1) |
| [`0.0.11756281@1796531885.005385344`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531885.005385344) | SUCCESS | create account 2 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531887.435019246`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531887.435019246) | SUCCESS | create account 3 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531889.648003281`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531889.648003281) | SUCCESS | create account 4 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531892.414648460`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531892.414648460) | SUCCESS | create account 5 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531894.361650274`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531894.361650274) | SUCCESS | create account 6 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531892.107849290`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531892.107849290) | SUCCESS | create account 7 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531896.080439925`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531896.080439925) | SUCCESS | create account 8 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531892.426852270`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531892.426852270) | SUCCESS | create account 9 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531896.589228949`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531896.589228949) | SUCCESS | create account 10 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531895.993904321`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531895.993904321) | SUCCESS | create account 11 (1 HBAR, maxAuto 1) |
| [`0.0.11756281@1796531896.312157361`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531896.312157361) | SUCCESS | create comparison account (1 HBAR, maxAuto 0) |
| [`0.0.11756281@1796531899.823368455`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531899.823368455) | SUCCESS | create S6 spike token |
| [`0.0.11756677@1796531897.809729377`](https://hashscan.io/testnet/transaction/0.0.11756677@1796531897.809729377) | SUCCESS | seed POT with 1000.00 spike DIAM |
| [`0.0.11756678@1796531897.981017423`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531897.981017423) | SUCCESS | POT -> 4 recipients (5 token entries) |
| [`0.0.11756678@1796531901.680209374`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531901.680209374) | SUCCESS | POT -> 9 recipients (10 token entries) |
| [`0.0.11756678@1796531901.829696059`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531901.829696059) | TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED | POT -> 10 recipients (11 token entries) |
| [`0.0.11756678@1796531904.028654656`](https://hashscan.io/testnet/transaction/0.0.11756678@1796531904.028654656) | TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED | POT -> 11 recipients (12 token entries) |
| [`0.0.11756281@1796531904.448614095`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531904.448614095) | SUCCESS | OPERATOR -> 4 recipients (5 HBAR entries) |
| [`0.0.11756281@1796531904.993607768`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531904.993607768) | SUCCESS | OPERATOR -> 9 recipients (10 HBAR entries) |
| [`0.0.11756281@1796531906.633879303`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531906.633879303) | TRANSFER_LIST_SIZE_LIMIT_EXCEEDED | OPERATOR -> 10 recipients (11 HBAR entries) |
| [`0.0.11756281@1796531904.800027119`](https://hashscan.io/testnet/transaction/0.0.11756281@1796531904.800027119) | TRANSFER_LIST_SIZE_LIMIT_EXCEEDED | OPERATOR -> 11 recipients (12 HBAR entries) |

### Ad-hoc experiment S1x: `netOfTransfers=true` (script not committed)

13 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796532001.159263867`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532001.159263867) | SUCCESS | create S1x spike token |
| [`0.0.11756677@1796532002.032260291`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532002.032260291) | SUCCESS | fee schedule -> fractional 1/4, netOfTransfers=true, to POT |
| [`0.0.11756281@1796532003.022003925`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532003.022003925) | SUCCESS | create player P1 |
| [`0.0.11756281@1796532001.864518542`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532001.864518542) | SUCCESS | create player P2 |
| [`0.0.11756677@1796532003.548959543`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532003.548959543) | SUCCESS | seed POT with 10.00 |
| [`0.0.11756677@1796532008.275401683`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532008.275401683) | SUCCESS | (a) HOUSE -> P1 100.00 (buy shape) |
| [`0.0.11756677@1796532006.070016912`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532006.070016912) | SUCCESS | (b) P1 -> HOUSE 40.00 (sell shape) |
| [`0.0.11756678@1796532009.197906109`](https://hashscan.io/testnet/transaction/0.0.11756678@1796532009.197906109) | SUCCESS | (c) POT -> P1 1.00 (payout shape) |
| [`0.0.11756677@1796532008.172580667`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532008.172580667) | SUCCESS | (d) P1 -> P2 8.00 (player to player) |
| [`0.0.11756677@1796532008.164042450`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532008.164042450) | SUCCESS | (e) P1 -> HOUSE 41.00 = whole balance (fee on top) |
| [`0.0.11756677@1796532010.358170084`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532010.358170084) | INSUFFICIENT_TOKEN_BALANCE | (f) P1 -> HOUSE 32.80 (sell everything) |
| [`0.0.11756677@1796532010.846446791`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532010.846446791) | SUCCESS | (g) P2 -> HOUSE 0.07 (rounding) |
| [`0.0.11756677@1796532013.254873392`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532013.254873392) | SUCCESS | (h) P2 -> HOUSE 0.03 (rounding) |

### Ad-hoc experiment S1d: a sell desk (script not committed)

8 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796532097.681961859`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532097.681961859) | SUCCESS | create S1d spike token |
| [`0.0.11756281@1796532099.470716658`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532099.470716658) | SUCCESS | create player P1 |
| [`0.0.11756281@1796532102.594422791`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532102.594422791) | SUCCESS | create sell desk DESK |
| [`0.0.11756677@1796532103.072575859`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532103.072575859) | SUCCESS | HOUSE -> P1 100.00 (buy) |
| [`0.0.11756677@1796532102.502903972`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532102.502903972) | SUCCESS | D1 P1 -> DESK 50.00 (sell to the desk) |
| [`0.0.11756677@1796532100.696490183`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532100.696490183) | SUCCESS | D2 DESK -> HOUSE 40.00 (sweep to the treasury) |
| [`0.0.11756677@1796532103.452484446`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532103.452484446) | SUCCESS | D3 atomic sell: P1 10.00 DIAM -> DESK, HOUSE 0.1 HBAR -> P1 |
| [`0.0.11756677@1796532103.028043319`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532103.028043319) | INSUFFICIENT_TOKEN_BALANCE | B1 P1 -50.00, HOUSE +40.00, POT +10.00 (explicit tax leg) |

## Sell desk (2026-12-06, UTC)

Sells and Shark dumps now send their DIAM to DESK, not HOUSE, so the network takes the 20% exit
tax. DESK's DIAM counts as the house's inventory. The S1 spike now also records why: a
transfer straight into HOUSE is untaxed, and so is the desk's sweep back to HOUSE.

### `pnpm run setup` again: PASS (creates DESK, keeps the rest)

1 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796532666.699452084`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532666.699452084) | SUCCESS | create DESK (1 HBAR) |

### `pnpm spike:s1` with the sell desk: PASS

10 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796532677.822480516`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532677.822480516) | SUCCESS | create S1 spike token |
| [`0.0.11756281@1796532676.308621294`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532676.308621294) | SUCCESS | create player P1 |
| [`0.0.11756281@1796532676.359801937`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532676.359801937) | SUCCESS | create player P2 |
| [`0.0.11756677@1796532678.325618437`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532678.325618437) | SUCCESS | seed POT with 10.00 spike DIAM |
| [`0.0.11756677@1796532678.513619945`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532678.513619945) | SUCCESS | primary design: 20% to POT, sells to the desk (a) HOUSE -> P1 100.00 (buy shape) |
| [`0.0.11756677@1796532679.038885415`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532679.038885415) | SUCCESS | primary design: 20% to POT, sells to the desk (b) P1 -> DESK 50.00 (sell shape: to the sell desk) |
| [`0.0.11756678@1796532681.168050075`](https://hashscan.io/testnet/transaction/0.0.11756678@1796532681.168050075) | SUCCESS | primary design: 20% to POT, sells to the desk (c) POT -> P1 1.00 (payout shape) |
| [`0.0.11756677@1796532680.183148671`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532680.183148671) | SUCCESS | primary design: 20% to POT, sells to the desk (d) P1 -> P2 10.00 (player to player) |
| [`0.0.11756677@1796532682.389987580`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532682.389987580) | SUCCESS | observe: P1 -> HOUSE 10.00 (a sell straight to the treasury) |
| [`0.0.11756677@1796532684.964256378`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532684.964256378) | SUCCESS | observe: DESK -> HOUSE 10.00 (sweep back to the treasury) |

### `pnpm spike:s3` with the sell desk: PASS

6 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796532688.430734505`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532688.430734505) | SUCCESS | create S3 spike token |
| [`0.0.11756281@1796532690.551652119`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532690.551652119) | SUCCESS | create player P |
| [`0.0.11756677@1796532691.055699942`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532691.055699942) | SUCCESS | buy: P 1 HBAR <-> HOUSE 10.00 DIAM |
| [`0.0.11756677@1796532691.667528238`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532691.667528238) | SUCCESS | sell: P 10.00 DIAM -> DESK, HOUSE 0.5 HBAR -> P |
| [`0.0.11756677@1796532690.655270354`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532690.655270354) | INVALID_SIGNATURE | sell without the player signature |
| [`0.0.11756677@1796532694.617249668`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532694.617249668) | INSUFFICIENT_ACCOUNT_BALANCE | buy that P cannot afford |

### `pnpm spike:s4` with the sell desk: PASS

7 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796532697.076431337`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532697.076431337) | SUCCESS | create S4 spike token |
| [`0.0.11756281@1796532694.157220208`](https://hashscan.io/testnet/transaction/0.0.11756281@1796532694.157220208) | SUCCESS | create player P |
| [`0.0.11756677@1796532696.742015338`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532696.742015338) | SUCCESS | seed: HOUSE -> P 100.00 |
| [`0.0.11756677@1796532699.477454761`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532699.477454761) | SUCCESS | clear the fee schedule (cash-out window opens) |
| [`0.0.11756677@1796532700.739280568`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.739280568) | SUCCESS | P -> DESK 10.00 during cash-out |
| [`0.0.11756677@1796532700.056521762`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.056521762) | SUCCESS | restore the exit tax (cash-out window closes) |
| [`0.0.11756677@1796532700.839952555`](https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.839952555) | SUCCESS | P -> DESK 10.00 after restore |


## Database, core loop and round 1 (2026-12-06, UTC)

- **Database:** `pnpm db:migrate` applied all 5 migrations to Supabase (session pooler).
  `pnpm db:check` passed every check:
  - TLS 1.3 with the certificate and hostname verified;
  - Postgres 17.12;
  - exact `BIGINT` round-trips;
  - no access to the `sharkbluff` schema for `anon`, `authenticated` or `service_role`;
  - the Data API refuses the schema (HTTP 406).
- **`pnpm check:core-loop`: PASS.**
  - A real join created player [`0.0.11763360`](https://hashscan.io/testnet/account/0.0.11763360)
    in 2384 ms end to end.
  - The player bought 71.39 DIAM for 0.99996966 HBAR, then sold 35.69 DIAM to the sell desk.
  - The sell's record shows the predicted 7.13 DIAM exit tax paid to POT.
  - The test started round 1.
- **Round 1, settled by an ad-hoc script** (the e2e server assembly, ENS off; not committed):
  - it ended the round early, as `POST /api/admin/round/end` does;
  - it posted the round's HCS messages and paid the pot from POT;
  - it cleared the exit tax for the cash-out window and restored it about 2 minutes later.
- **A bug the core-loop test found:** Hedera no longer answers `AccountBalanceQuery` (SDK
  deprecation). The server therefore believed the Shark had 0 HBAR, and round 1's start topped
  it up by the full 200 HBAR instead of 180. The Shark now holds 220 HBAR. Round 1's recorded
  Shark PnL is off by those 20 HBAR. The server now reads the Shark's HBAR from the mirror node.

### `pnpm check:core-loop`: PASS

3 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796565398.874874133`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565398.874874133) | ready | join: AccountCreate funded with START_HBAR |
| [`0.0.11756677@1796565406.040797325`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565406.040797325) | 200 | buy: HBAR -> DIAM atomic swap |
| [`0.0.11756677@1796565409.462551721`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565409.462551721) | 200 | sell: DIAM -> HBAR atomic swap with exit tax |

### Round 1 settlement (ad-hoc script)

6 transactions.

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756677@1796565769.516926716`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565769.516926716) | success | hcs_message |
| [`0.0.11756678@1796565771.045801065`](https://hashscan.io/testnet/transaction/0.0.11756678@1796565771.045801065) | success | payout |
| [`0.0.11756677@1796565774.561350795`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565774.561350795) | success | hcs_message |
| [`0.0.11756677@1796565776.140771857`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565776.140771857) | success | hcs_message |
| [`0.0.11756677@1796565778.427416024`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565778.427416024) | success | fee_waive |
| [`0.0.11756677@1796565902.052107223`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565902.052107223) | success | fee_restore |

## `pnpm e2e`: a full round on testnet (2026-12-06, UTC)

Run with `START_HBAR=10 E2E_BOTS=4` on the command line, to save testnet HBAR. Every Hedera check
passed. The run then stopped at its last step, the ENS read-back, because `SEPOLIA_RPC_URL` has no
access token and QuickNode answered HTTP 401.

Checks (verbatim):

```
PASS  a player joins with a funded custodial account (0.0.11763482)
PASS  the player buys DIAM (142.62 DIAM)
PASS  an S lock freezes the player on Hedera (0.0.11756677@1796565958.068630183)
no    the unfreeze is scheduled on Hedera (S2) (server-timer fallback)
PASS  a sell in the cash-out window pays no exit tax (200 tax 0)
PASS  the player sold during the cash-out window
PASS  the exit tax was waived and restored
PASS  the lock ended with a confirmed unfreeze (timer)
no    the network ran the scheduled unfreeze (S2) (timer)
PASS  every payout transfer succeeded
PASS  the snapshot reveal hashes to the commit
PASS  every Shark plan reveal hashes to its commit (1 plans)
PASS  the payout list hashes to round_end and splits the pot pro rata
PASS  round_end is on HCS (seq 23)
PASS  ENS record writes drained (one multicall per name) (0 still open)
```

`round_end: {"endMs":"1796566140092","paid":5,"parts":1,"payoutHash":"f67f6c13e90a908b621fb38de5cfe0be3009dc5c3a833d74afde5b19373b5825","potDiam":"1400.85","potUnits":"140085","roundId":"2","scored":5,"sharkBeatCrowd":false,"sharkPnlHbar":"-28.63134569","snapshotCommit":"f86ce87e5c89786ac47c177f3a5a6bc085f7334031e7282c4fb904fcbd477b8a","startMs":"1796565960092","type":"round_end","winners":5}`

43 transactions. The HCS messages are on topic
[`0.0.11756682`](https://hashscan.io/testnet/topic/0.0.11756682).

| Transaction | Status | What |
|---|---|---|
| [`0.0.11756281@1796565943.585746722`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565943.585746722) | success | account_create |
| [`0.0.11756281@1796565945.457768130`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565945.457768130) | success | account_create |
| [`0.0.11756281@1796565948.099199578`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565948.099199578) | success | account_create |
| [`0.0.11756281@1796565947.498406373`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565947.498406373) | success | account_create |
| [`0.0.11756281@1796565948.248820759`](https://hashscan.io/testnet/transaction/0.0.11756281@1796565948.248820759) | success | account_create |
| [`0.0.11756677@1796565954.259123654`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565954.259123654) | success | buy |
| [`0.0.11756677@1796565953.822087179`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565953.822087179) | success | hcs_message |
| [`0.0.11756677@1796565958.068630183`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565958.068630183) | success | lock |
| [`0.0.11756677@1796565961.796770486`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565961.796770486) | failed | unlock_schedule |
| [`0.0.11756677@1796565959.303973909`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565959.303973909) | success | hcs_message |
| [`0.0.11756679@1796565960.751140322`](https://hashscan.io/testnet/transaction/0.0.11756679@1796565960.751140322) | success | hcs_message |
| [`0.0.11756677@1796565970.751179633`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565970.751179633) | success | unlock |
| [`0.0.11756677@1796565968.133268636`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565968.133268636) | success | hcs_message |
| [`0.0.11756677@1796565973.685042452`](https://hashscan.io/testnet/transaction/0.0.11756677@1796565973.685042452) | success | buy |
| [`0.0.11756679@1796565979.968323729`](https://hashscan.io/testnet/transaction/0.0.11756679@1796565979.968323729) | success | shark_dump |
| [`0.0.11756679@1796565985.159632196`](https://hashscan.io/testnet/transaction/0.0.11756679@1796565985.159632196) | success | hcs_message |
| [`0.0.11756677@1796566001.048313618`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566001.048313618) | success | buy |
| [`0.0.11756679@1796566002.891366204`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566002.891366204) | success | shark_dump |
| [`0.0.11756679@1796566006.698559078`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566006.698559078) | success | hcs_message |
| [`0.0.11756677@1796566002.382349164`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566002.382349164) | success | buy |
| [`0.0.11756677@1796566015.805151359`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566015.805151359) | success | buy |
| [`0.0.11756679@1796566021.971743958`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566021.971743958) | success | shark_dump |
| [`0.0.11756679@1796566021.791432350`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566021.791432350) | success | hcs_message |
| [`0.0.11756677@1796566032.793373232`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566032.793373232) | success | buy |
| [`0.0.11756677@1796566039.954170039`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566039.954170039) | success | hcs_message |
| [`0.0.11756679@1796566040.622013904`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566040.622013904) | success | shark_dump |
| [`0.0.11756679@1796566044.757842368`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566044.757842368) | success | hcs_message |
| [`0.0.11756677@1796566048.053551136`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566048.053551136) | success | sell |
| [`0.0.11756677@1796566051.743615286`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566051.743615286) | success | hcs_message |
| [`0.0.11756677@1796566062.666496801`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566062.666496801) | success | hcs_message |
| [`0.0.11756679@1796566062.850823565`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566062.850823565) | success | hcs_message |
| [`0.0.11756679@1796566066.469994208`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566066.469994208) | success | hcs_message |
| [`0.0.11756679@1796566084.698423834`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566084.698423834) | success | hcs_message |
| [`0.0.11756679@1796566102.479453442`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566102.479453442) | success | hcs_message |
| [`0.0.11756679@1796566122.063013341`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566122.063013341) | success | shark_buy |
| [`0.0.11756679@1796566122.643011050`](https://hashscan.io/testnet/transaction/0.0.11756679@1796566122.643011050) | success | hcs_message |
| [`0.0.11756677@1796566134.788203196`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566134.788203196) | success | hcs_message |
| [`0.0.11756678@1796566138.699127300`](https://hashscan.io/testnet/transaction/0.0.11756678@1796566138.699127300) | success | payout |
| [`0.0.11756677@1796566142.484354509`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566142.484354509) | success | hcs_message |
| [`0.0.11756677@1796566142.954950817`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566142.954950817) | success | hcs_message |
| [`0.0.11756677@1796566147.238735613`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566147.238735613) | success | fee_waive |
| [`0.0.11756677@1796566149.673580982`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566149.673580982) | success | sell |
| [`0.0.11756677@1796566268.913716693`](https://hashscan.io/testnet/transaction/0.0.11756677@1796566268.913716693) | success | fee_restore |
