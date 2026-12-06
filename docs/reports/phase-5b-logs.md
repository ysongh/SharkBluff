# Phase 5b logs: first testnet runs and the sell desk

Verbatim output of every command in [phase-5b.md](phase-5b.md), in the order they ran on
2026-12-06 (UTC). Each was run with its output written to a file, then printed.

## `pnpm run setup` (exit 0)

```

> shark-bluff@ setup /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/setup.ts

generated ENCRYPTION_KEY, ADMIN_TOKEN (written to .env.local, not printed)
  TX  create HOUSE (100 HBAR): 0.0.11756281@1796531670.048138694 [SUCCESS] https://hashscan.io/testnet/transaction/0.0.11756281@1796531670.048138694
HOUSE: 0.0.11756677 (created) https://hashscan.io/testnet/account/0.0.11756677
  TX  create POT (20 HBAR): 0.0.11756281@1796531671.309493154 [SUCCESS] https://hashscan.io/testnet/transaction/0.0.11756281@1796531671.309493154
POT: 0.0.11756678 (created) https://hashscan.io/testnet/account/0.0.11756678
  TX  create SHARK (20 HBAR): 0.0.11756281@1796531673.182280740 [SUCCESS] https://hashscan.io/testnet/transaction/0.0.11756281@1796531673.182280740
SHARK: 0.0.11756679 (created) https://hashscan.io/testnet/account/0.0.11756679
  TX  create DIAM token: 0.0.11756281@1796531675.627604807 [SUCCESS] https://hashscan.io/testnet/transaction/0.0.11756281@1796531675.627604807
TOKEN: 0.0.11756680 (created) https://hashscan.io/testnet/token/0.0.11756680
  TX  create HCS topic: 0.0.11756281@1796531673.131991671 [SUCCESS] https://hashscan.io/testnet/transaction/0.0.11756281@1796531673.131991671
TOPIC: 0.0.11756682 (created) https://hashscan.io/testnet/topic/0.0.11756682
PASS: setup complete; .env.local updated (secrets not printed)
transaction IDs (5):
  0.0.11756281@1796531670.048138694  SUCCESS  create HOUSE (100 HBAR)
  0.0.11756281@1796531671.309493154  SUCCESS  create POT (20 HBAR)
  0.0.11756281@1796531673.182280740  SUCCESS  create SHARK (20 HBAR)
  0.0.11756281@1796531675.627604807  SUCCESS  create DIAM token
  0.0.11756281@1796531673.131991671  SUCCESS  create HCS topic
```

## `pnpm spike:s1` (exit 1), before the sell desk

```

> shark-bluff@ spike:s1 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s1-fee-exemption.ts

=== S1: fee exemption (PRP §4.2)
  TX    create S1 spike token: 0.0.11756281@1796531699.274545285 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531699.274545285
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756686
  TX    create player P1: 0.0.11756281@1796531701.990919280 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531701.990919280
  LINK  player P1: https://hashscan.io/testnet/account/0.0.11756687
  TX    create player P2: 0.0.11756281@1796531704.985705198 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531704.985705198
  LINK  player P2: https://hashscan.io/testnet/account/0.0.11756688
  TX    seed POT with 10.00 spike DIAM: 0.0.11756677@1796531701.820513086 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531701.820513086
  --- primary design: 20% to POT
  TX    primary design: 20% to POT (a) HOUSE -> P1 100.00 (buy shape): 0.0.11756677@1796531704.140021861 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531704.140021861
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  yes   (a) a transfer sent by HOUSE is not taxed
  TX    primary design: 20% to POT (b) P1 -> HOUSE 50.00 (sell shape): 0.0.11756677@1796531707.812021606 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531707.812021606
        deltas: from -5000, to 5000, POT 0; assessed custom fees: none
  no    (b) a player selling to HOUSE pays 1/5 to POT (expected 1000 units)
  TX    primary design: 20% to POT (c) POT -> P1 1.00 (payout shape): 0.0.11756678@1796531705.086003112 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796531705.086003112
        deltas: from -100, to 100, POT -100; assessed custom fees: none
  yes   (c) a transfer sent by POT is not taxed
  TX    primary design: 20% to POT (d) P1 -> P2 10.00 (player to player): 0.0.11756677@1796531708.442946381 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531708.442946381
        deltas: from -1000, to 800, POT 200; assessed custom fees: 200 units -> 0.0.11756678 (paid by 0.0.11756688)
  yes   (d) a player-to-player transfer is taxed
  FAIL  player transfers are taxed as designed (not covered by the PRP fallbacks)
--- S1 transaction IDs (8):
  0.0.11756281@1796531699.274545285  SUCCESS  create S1 spike token
  0.0.11756281@1796531701.990919280  SUCCESS  create player P1
  0.0.11756281@1796531704.985705198  SUCCESS  create player P2
  0.0.11756677@1796531701.820513086  SUCCESS  seed POT with 10.00 spike DIAM
  0.0.11756677@1796531704.140021861  SUCCESS  primary design: 20% to POT (a) HOUSE -> P1 100.00 (buy shape)
  0.0.11756677@1796531707.812021606  SUCCESS  primary design: 20% to POT (b) P1 -> HOUSE 50.00 (sell shape)
  0.0.11756678@1796531705.086003112  SUCCESS  primary design: 20% to POT (c) POT -> P1 1.00 (payout shape)
  0.0.11756677@1796531708.442946381  SUCCESS  primary design: 20% to POT (d) P1 -> P2 10.00 (player to player)
=== S1 RESULT: FAIL (player transfers were not taxed as designed: owner decision needed)
 ELIFECYCLE  Command failed with exit code 1.
```

## `pnpm spike:s3` (exit 1), before the sell desk

```

> shark-bluff@ spike:s3 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s3-atomic-swap.ts

=== S3: atomic HBAR <-> token swap signed by two parties (PRP §4.1)
  TX    create S3 spike token: 0.0.11756281@1796531710.979488806 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531710.979488806
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756691
  TX    create player P: 0.0.11756281@1796531714.832130689 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531714.832130689
  LINK  player P: https://hashscan.io/testnet/account/0.0.11756692
  TX    buy: P 1 HBAR <-> HOUSE 10.00 DIAM: 0.0.11756677@1796531715.291292604 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531715.291292604
  PASS  buy settles both legs in one transaction (SUCCESS)
  PASS  buy: P pays exactly the price; HOUSE pays the network fee (P HBAR delta -100000000 tinybars)
  PASS  buy: P receives the tokens
  TX    sell: P 10.00 DIAM <-> HOUSE 0.5 HBAR: 0.0.11756677@1796531714.551646908 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531714.551646908
  PASS  sell settles both legs in one transaction (SUCCESS)
  PASS  sell: P receives exactly the refund
  FAIL  sell: exit tax 1/5 assessed to POT inside the swap (no fee)
  FAIL  sell: HOUSE receives the tokens net of tax
  TX    sell without the player signature: 0.0.11756677@1796531714.877100408 [INVALID_SIGNATURE]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531714.877100408
  PASS  a swap missing the player signature is rejected (INVALID_SIGNATURE)
  TX    buy that P cannot afford: 0.0.11756677@1796531716.821393024 [INSUFFICIENT_ACCOUNT_BALANCE]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531716.821393024
  PASS  an unaffordable swap fails as a whole (INSUFFICIENT_ACCOUNT_BALANCE)
--- S3 transaction IDs (6):
  0.0.11756281@1796531710.979488806  SUCCESS  create S3 spike token
  0.0.11756281@1796531714.832130689  SUCCESS  create player P
  0.0.11756677@1796531715.291292604  SUCCESS  buy: P 1 HBAR <-> HOUSE 10.00 DIAM
  0.0.11756677@1796531714.551646908  SUCCESS  sell: P 10.00 DIAM <-> HOUSE 0.5 HBAR
  0.0.11756677@1796531714.877100408  INVALID_SIGNATURE  sell without the player signature
  0.0.11756677@1796531716.821393024  INSUFFICIENT_ACCOUNT_BALANCE  buy that P cannot afford
=== S3 RESULT: FAIL (atomic two-party swaps work)
 ELIFECYCLE  Command failed with exit code 1.
```

## `pnpm spike:s4` (exit 1), before the sell desk

```

> shark-bluff@ spike:s4 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s4-fee-schedule.ts

=== S4: clear and restore the fee schedule (PRP §4.9)
  TX    create S4 spike token: 0.0.11756281@1796531722.433798883 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531722.433798883
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756693
  TX    create player P: 0.0.11756281@1796531722.456905569 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531722.456905569
  LINK  player P: https://hashscan.io/testnet/account/0.0.11756694
  TX    seed: HOUSE -> P 100.00: 0.0.11756677@1796531725.543927921 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531725.543927921
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  PASS  the token starts with the exit tax (fractional 1/5 -> 0.0.11756678 (UNKNOWN (false), allCollectorsAreExempt=false))
  TX    clear the fee schedule (cash-out window opens): 0.0.11756677@1796531726.847212170 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531726.847212170
  PASS  the fee schedule is empty (no fees)
  TX    P -> HOUSE 10.00 during cash-out: 0.0.11756677@1796531728.447755215 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531728.447755215
        deltas: from -1000, to 1000, POT 0; assessed custom fees: none
  PASS  no tax during the cash-out window (SUCCESS)
  TX    restore the exit tax (cash-out window closes): 0.0.11756677@1796531726.306737959 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531726.306737959
  PASS  the fee schedule is restored (fractional 1/5 -> 0.0.11756678 (UNKNOWN (false), allCollectorsAreExempt=false))
  TX    P -> HOUSE 10.00 after restore: 0.0.11756677@1796531729.100408825 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531729.100408825
        deltas: from -1000, to 1000, POT 0; assessed custom fees: none
  FAIL  the tax applies again after restore (expected 200 units to POT)
--- S4 transaction IDs (7):
  0.0.11756281@1796531722.433798883  SUCCESS  create S4 spike token
  0.0.11756281@1796531722.456905569  SUCCESS  create player P
  0.0.11756677@1796531725.543927921  SUCCESS  seed: HOUSE -> P 100.00
  0.0.11756677@1796531726.847212170  SUCCESS  clear the fee schedule (cash-out window opens)
  0.0.11756677@1796531728.447755215  SUCCESS  P -> HOUSE 10.00 during cash-out
  0.0.11756677@1796531726.306737959  SUCCESS  restore the exit tax (cash-out window closes)
  0.0.11756677@1796531729.100408825  SUCCESS  P -> HOUSE 10.00 after restore
=== S4 RESULT: FAIL (fee schedule cleared and restored)
 ELIFECYCLE  Command failed with exit code 1.
```

## `pnpm spike:s2` (exit 0)

```

> shark-bluff@ spike:s2 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s2-freeze-schedule.ts

=== S2: freeze + scheduled unfreeze (PRP §4.5)
  TX    create S2 spike token: 0.0.11756281@1796531829.094484787 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531829.094484787
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756710
  TX    create player P: 0.0.11756281@1796531830.466345693 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531830.466345693
  LINK  player P: https://hashscan.io/testnet/account/0.0.11756711
  TX    seed: HOUSE -> P 100.00: 0.0.11756677@1796531833.808707025 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531833.808707025
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  TX    freeze P (HOUSE holds the freeze key): 0.0.11756677@1796531831.583543671 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531831.583543671
  TX    P -> HOUSE while frozen: 0.0.11756677@1796531831.156077861 [ACCOUNT_FROZEN_FOR_TOKEN]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531831.156077861
  PASS  a frozen account cannot send DIAM (ACCOUNT_FROZEN_FOR_TOKEN)
  TX    HOUSE -> P while frozen: 0.0.11756677@1796531834.145816454 [ACCOUNT_FROZEN_FOR_TOKEN]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531834.145816454
  PASS  a frozen account cannot receive DIAM (ACCOUNT_FROZEN_FOR_TOKEN)
  TX    schedule TokenUnfreeze for 2026-12-06T04:38:06.117Z: 0.0.11756677@1796531835.068318354 [SCHEDULED_TRANSACTION_NOT_IN_WHITELIST]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531835.068318354
  no    TokenUnfreeze can be scheduled with waitForExpiry (SCHEDULED_TRANSACTION_NOT_IN_WHITELIST)
  --- fallback (PRP §4.5): server-timer unfreeze at lock end (45s)
  TX    fallback: TokenUnfreeze at lock end: 0.0.11756677@1796531880.322037234 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531880.322037234
  TX    P -> HOUSE after timer unfreeze: 0.0.11756677@1796531880.234926327 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531880.234926327
        deltas: from -1000, to 1000, POT 0; assessed custom fees: none
  PASS  timer unfreeze restores transfers (SUCCESS)
--- S2 transaction IDs (9):
  0.0.11756281@1796531829.094484787  SUCCESS  create S2 spike token
  0.0.11756281@1796531830.466345693  SUCCESS  create player P
  0.0.11756677@1796531833.808707025  SUCCESS  seed: HOUSE -> P 100.00
  0.0.11756677@1796531831.583543671  SUCCESS  freeze P (HOUSE holds the freeze key)
  0.0.11756677@1796531831.156077861  ACCOUNT_FROZEN_FOR_TOKEN  P -> HOUSE while frozen
  0.0.11756677@1796531834.145816454  ACCOUNT_FROZEN_FOR_TOKEN  HOUSE -> P while frozen
  0.0.11756677@1796531835.068318354  SCHEDULED_TRANSACTION_NOT_IN_WHITELIST  schedule TokenUnfreeze for 2026-12-06T04:38:06.117Z
  0.0.11756677@1796531880.322037234  SUCCESS  fallback: TokenUnfreeze at lock end
  0.0.11756677@1796531880.234926327  SUCCESS  P -> HOUSE after timer unfreeze
=== S2 RESULT: PASS (FALLBACK required: scheduling TokenUnfreeze failed with SCHEDULED_TRANSACTION_NOT_IN_WHITELIST; use a server timer)
```

## `pnpm spike:s6` (exit 0)

```

> shark-bluff@ spike:s6 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s6-limits-and-accounts.ts

=== S6: transfer-list limits and custodial account time/cost
  TX    create account 1 (START_HBAR=20, maxAuto 1): 0.0.11756281@1796531888.277150372 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531888.277150372
        0.0.11756721: 978 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 2 (1 HBAR, maxAuto 1): 0.0.11756281@1796531885.005385344 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531885.005385344
        0.0.11756722: 1077 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 3 (1 HBAR, maxAuto 1): 0.0.11756281@1796531887.435019246 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531887.435019246
        0.0.11756726: 1097 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 4 (1 HBAR, maxAuto 1): 0.0.11756281@1796531889.648003281 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531889.648003281
        0.0.11756727: 751 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 5 (1 HBAR, maxAuto 1): 0.0.11756281@1796531892.414648460 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531892.414648460
        0.0.11756728: 841 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 6 (1 HBAR, maxAuto 1): 0.0.11756281@1796531894.361650274 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531894.361650274
        0.0.11756729: 750 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 7 (1 HBAR, maxAuto 1): 0.0.11756281@1796531892.107849290 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531892.107849290
        0.0.11756730: 719 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 8 (1 HBAR, maxAuto 1): 0.0.11756281@1796531896.080439925 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531896.080439925
        0.0.11756731: 757 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 9 (1 HBAR, maxAuto 1): 0.0.11756281@1796531892.426852270 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531892.426852270
        0.0.11756732: 1049 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 10 (1 HBAR, maxAuto 1): 0.0.11756281@1796531896.589228949 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531896.589228949
        0.0.11756733: 774 ms execute->receipt, fee 1.00060035 HBAR
  TX    create account 11 (1 HBAR, maxAuto 1): 0.0.11756281@1796531895.993904321 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531895.993904321
        0.0.11756734: 761 ms execute->receipt, fee 1.00060035 HBAR
  TX    create comparison account (1 HBAR, maxAuto 0): 0.0.11756281@1796531896.312157361 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531896.312157361
        0.0.11756735: 749 ms execute->receipt, fee 1.00060035 HBAR
  account creation over 12 runs: min 719 ms, median 774 ms, max 1097 ms
  fees: START_HBAR account 1.00060035 HBAR; 1-HBAR accounts 1.00060035 HBAR; maxAuto 0 1.00060035 HBAR
  PASS  custodial account creation time and fee measured (median 774 ms)
  TX    create S6 spike token: 0.0.11756281@1796531899.823368455 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531899.823368455
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756736
  TX    seed POT with 1000.00 spike DIAM: 0.0.11756677@1796531897.809729377 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796531897.809729377
  TX    POT -> 4 recipients (5 token entries): 0.0.11756678@1796531897.981017423 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796531897.981017423
  TX    POT -> 9 recipients (10 token entries): 0.0.11756678@1796531901.680209374 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796531901.680209374
  TX    POT -> 10 recipients (11 token entries): 0.0.11756678@1796531901.829696059 [TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796531901.829696059
  TX    POT -> 11 recipients (12 token entries): 0.0.11756678@1796531904.028654656 [TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796531904.028654656
  TX    OPERATOR -> 4 recipients (5 HBAR entries): 0.0.11756281@1796531904.448614095 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531904.448614095
  TX    OPERATOR -> 9 recipients (10 HBAR entries): 0.0.11756281@1796531904.993607768 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531904.993607768
  TX    OPERATOR -> 10 recipients (11 HBAR entries): 0.0.11756281@1796531906.633879303 [TRANSFER_LIST_SIZE_LIMIT_EXCEEDED]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531906.633879303
  TX    OPERATOR -> 11 recipients (12 HBAR entries): 0.0.11756281@1796531904.800027119 [TRANSFER_LIST_SIZE_LIMIT_EXCEEDED]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796531904.800027119
  token transfer list: largest successful list 10 entries; first failure 11 entries -> TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED
  HBAR transfer list: largest successful list 10 entries; first failure 11 entries -> TRANSFER_LIST_SIZE_LIMIT_EXCEEDED
  PASS  token transfer-list limit measured (10 entries)
  PASS  HBAR transfer-list limit measured (10 entries)
--- S6 transaction IDs (22):
  0.0.11756281@1796531888.277150372  SUCCESS  create account 1 (START_HBAR=20, maxAuto 1)
  0.0.11756281@1796531885.005385344  SUCCESS  create account 2 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531887.435019246  SUCCESS  create account 3 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531889.648003281  SUCCESS  create account 4 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531892.414648460  SUCCESS  create account 5 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531894.361650274  SUCCESS  create account 6 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531892.107849290  SUCCESS  create account 7 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531896.080439925  SUCCESS  create account 8 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531892.426852270  SUCCESS  create account 9 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531896.589228949  SUCCESS  create account 10 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531895.993904321  SUCCESS  create account 11 (1 HBAR, maxAuto 1)
  0.0.11756281@1796531896.312157361  SUCCESS  create comparison account (1 HBAR, maxAuto 0)
  0.0.11756281@1796531899.823368455  SUCCESS  create S6 spike token
  0.0.11756677@1796531897.809729377  SUCCESS  seed POT with 1000.00 spike DIAM
  0.0.11756678@1796531897.981017423  SUCCESS  POT -> 4 recipients (5 token entries)
  0.0.11756678@1796531901.680209374  SUCCESS  POT -> 9 recipients (10 token entries)
  0.0.11756678@1796531901.829696059  TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED  POT -> 10 recipients (11 token entries)
  0.0.11756678@1796531904.028654656  TOKEN_TRANSFER_LIST_SIZE_LIMIT_EXCEEDED  POT -> 11 recipients (12 token entries)
  0.0.11756281@1796531904.448614095  SUCCESS  OPERATOR -> 4 recipients (5 HBAR entries)
  0.0.11756281@1796531904.993607768  SUCCESS  OPERATOR -> 9 recipients (10 HBAR entries)
  0.0.11756281@1796531906.633879303  TRANSFER_LIST_SIZE_LIMIT_EXCEEDED  OPERATOR -> 10 recipients (11 HBAR entries)
  0.0.11756281@1796531904.800027119  TRANSFER_LIST_SIZE_LIMIT_EXCEEDED  OPERATOR -> 11 recipients (12 HBAR entries)
=== S6 RESULT: PASS (payout batches of <= 9 recipients per POT transfer; account creation median 774 ms)
```

## Ad-hoc experiment S1x: `pnpm exec tsx <scratchpad>/s1-exclusive.mts` (exit 1)

```
=== S1x: exit tax with netOfTransfers=true (sender pays), 1/4 of the amount sent
  TX    create S1x spike token: 0.0.11756281@1796532001.159263867 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532001.159263867
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756753
  TX    fee schedule -> fractional 1/4, netOfTransfers=true, to POT: 0.0.11756677@1796532002.032260291 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532002.032260291
        fees now: fractional 1/4 -> 0.0.11756678 (UNKNOWN (true), allCollectorsAreExempt=false)
  TX    create player P1: 0.0.11756281@1796532003.022003925 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532003.022003925
  LINK  player P1: https://hashscan.io/testnet/account/0.0.11756755
  TX    create player P2: 0.0.11756281@1796532001.864518542 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532001.864518542
  LINK  player P2: https://hashscan.io/testnet/account/0.0.11756756
  TX    seed POT with 10.00: 0.0.11756677@1796532003.548959543 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532003.548959543
  TX    (a) HOUSE -> P1 100.00 (buy shape): 0.0.11756677@1796532008.275401683 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532008.275401683
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  PASS  (a) a transfer sent by HOUSE is not taxed
  TX    (b) P1 -> HOUSE 40.00 (sell shape): 0.0.11756677@1796532006.070016912 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532006.070016912
        deltas: from -4000, to 4000, POT 0; assessed custom fees: none
  FAIL  (b) a sell to HOUSE is taxed 1/4 of the amount sent, to POT, paid by the player (fees [])
  TX    (c) POT -> P1 1.00 (payout shape): 0.0.11756678@1796532009.197906109 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796532009.197906109
        deltas: from -100, to 100, POT -100; assessed custom fees: none
  PASS  (c) a transfer sent by POT is not taxed
  TX    (d) P1 -> P2 8.00 (player to player): 0.0.11756677@1796532008.172580667 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532008.172580667
        deltas: from -1000, to 800, POT 200; assessed custom fees: 200 units -> 0.0.11756678 (paid by 0.0.11756755)
  PASS  (d) a player-to-player transfer is taxed, paid by the sender
  TX    (e) P1 -> HOUSE 41.00 = whole balance (fee on top): 0.0.11756677@1796532008.164042450 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532008.164042450
        deltas: from -4100, to 4100, POT 0; assessed custom fees: none
  no    (e) sending the whole balance fails (the sender must also cover the fee) (SUCCESS)
  TX    (f) P1 -> HOUSE 32.80 (sell everything): 0.0.11756677@1796532010.358170084 [INSUFFICIENT_TOKEN_BALANCE]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532010.358170084
  FAIL  (f) selling everything works: amount 0.8 x balance, fee 0.2 x balance
  TX    (g) P2 -> HOUSE 0.07 (rounding): 0.0.11756677@1796532010.846446791 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532010.846446791
        deltas: from -7, to 7, POT 0; assessed custom fees: none
  yes   (g) fee on 7 units: none (1 = rounds down, 2 = rounds up)
  TX    (h) P2 -> HOUSE 0.03 (rounding): 0.0.11756677@1796532013.254873392 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532013.254873392
        deltas: from -3, to 3, POT 0; assessed custom fees: none
  yes   (h) fee on 3 units: none (0/none = small sells escape the tax)
--- S1x transaction IDs (13):
  0.0.11756281@1796532001.159263867  SUCCESS  create S1x spike token
  0.0.11756677@1796532002.032260291  SUCCESS  fee schedule -> fractional 1/4, netOfTransfers=true, to POT
  0.0.11756281@1796532003.022003925  SUCCESS  create player P1
  0.0.11756281@1796532001.864518542  SUCCESS  create player P2
  0.0.11756677@1796532003.548959543  SUCCESS  seed POT with 10.00
  0.0.11756677@1796532008.275401683  SUCCESS  (a) HOUSE -> P1 100.00 (buy shape)
  0.0.11756677@1796532006.070016912  SUCCESS  (b) P1 -> HOUSE 40.00 (sell shape)
  0.0.11756678@1796532009.197906109  SUCCESS  (c) POT -> P1 1.00 (payout shape)
  0.0.11756677@1796532008.172580667  SUCCESS  (d) P1 -> P2 8.00 (player to player)
  0.0.11756677@1796532008.164042450  SUCCESS  (e) P1 -> HOUSE 41.00 = whole balance (fee on top)
  0.0.11756677@1796532010.358170084  INSUFFICIENT_TOKEN_BALANCE  (f) P1 -> HOUSE 32.80 (sell everything)
  0.0.11756677@1796532010.846446791  SUCCESS  (g) P2 -> HOUSE 0.07 (rounding)
  0.0.11756677@1796532013.254873392  SUCCESS  (h) P2 -> HOUSE 0.03 (rounding)
=== S1x RESULT: FAIL (netOfTransfers=true charges the sender; see the checks above)
```

## Ad-hoc experiment S1d: `pnpm exec tsx <scratchpad>/s1-desk.mts` (exit 1)

```
=== S1d: exit tax via a sell desk (D) or an explicit POT leg (B)
  TX    create S1d spike token: 0.0.11756281@1796532097.681961859 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532097.681961859
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756770
  TX    create player P1: 0.0.11756281@1796532099.470716658 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532099.470716658
  LINK  player P1: https://hashscan.io/testnet/account/0.0.11756771
  TX    create sell desk DESK: 0.0.11756281@1796532102.594422791 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532102.594422791
  LINK  sell desk DESK: https://hashscan.io/testnet/account/0.0.11756772
  TX    HOUSE -> P1 100.00 (buy): 0.0.11756677@1796532103.072575859 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532103.072575859
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  TX    D1 P1 -> DESK 50.00 (sell to the desk): 0.0.11756677@1796532102.502903972 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532102.502903972
        deltas: from -5000, to 4000, POT 1000; assessed custom fees: 1000 units -> 0.0.11756678 (paid by 0.0.11756772)
  PASS  D1 a sell to the desk is taxed 1/5 to POT
  TX    D2 DESK -> HOUSE 40.00 (sweep to the treasury): 0.0.11756677@1796532100.696490183 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532100.696490183
        deltas: from -4000, to 4000, POT 0; assessed custom fees: none
  PASS  D2 the desk-to-treasury sweep is not taxed
  TX    D3 atomic sell: P1 10.00 DIAM -> DESK, HOUSE 0.1 HBAR -> P1: 0.0.11756677@1796532103.452484446 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532103.452484446
  PASS  D3 the atomic sell (HBAR + DIAM legs) to the desk is taxed 1/5
  TX    B1 P1 -50.00, HOUSE +40.00, POT +10.00 (explicit tax leg): 0.0.11756677@1796532103.028043319 [INSUFFICIENT_TOKEN_BALANCE]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532103.028043319
  FAIL  B1 the explicit legs settle exactly, with no extra custom fee (fees 0)
  LINK  desk account: https://hashscan.io/testnet/account/0.0.11756772
--- S1d transaction IDs (8):
  0.0.11756281@1796532097.681961859  SUCCESS  create S1d spike token
  0.0.11756281@1796532099.470716658  SUCCESS  create player P1
  0.0.11756281@1796532102.594422791  SUCCESS  create sell desk DESK
  0.0.11756677@1796532103.072575859  SUCCESS  HOUSE -> P1 100.00 (buy)
  0.0.11756677@1796532102.502903972  SUCCESS  D1 P1 -> DESK 50.00 (sell to the desk)
  0.0.11756677@1796532100.696490183  SUCCESS  D2 DESK -> HOUSE 40.00 (sweep to the treasury)
  0.0.11756677@1796532103.452484446  SUCCESS  D3 atomic sell: P1 10.00 DIAM -> DESK, HOUSE 0.1 HBAR -> P1
  0.0.11756677@1796532103.028043319  INSUFFICIENT_TOKEN_BALANCE  B1 P1 -50.00, HOUSE +40.00, POT +10.00 (explicit tax leg)
=== S1d RESULT: FAIL (see the checks above)
```

## `pnpm run setup` again, after the sell-desk change (exit 0)

```

> shark-bluff@ setup /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/setup.ts

HOUSE: 0.0.11756677 (exists, kept)
POT: 0.0.11756678 (exists, kept)
SHARK: 0.0.11756679 (exists, kept)
  TX  create DESK (1 HBAR): 0.0.11756281@1796532666.699452084 [SUCCESS] https://hashscan.io/testnet/transaction/0.0.11756281@1796532666.699452084
DESK: 0.0.11756860 (created) https://hashscan.io/testnet/account/0.0.11756860
TOKEN: 0.0.11756680 DIAM (exists, kept); fees: fractional 1/5 -> 0.0.11756678 (UNKNOWN (false), allCollectorsAreExempt=false)
TOPIC: 0.0.11756682 (exists, kept)
PASS: setup complete; .env.local updated (secrets not printed)
transaction IDs (1):
  0.0.11756281@1796532666.699452084  SUCCESS  create DESK (1 HBAR)
```

## `pnpm spike:s1` with the sell desk (exit 0)

```

> shark-bluff@ spike:s1 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s1-fee-exemption.ts

=== S1: fee exemption (PRP §4.2)
  TX    create S1 spike token: 0.0.11756281@1796532677.822480516 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532677.822480516
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756864
  TX    create player P1: 0.0.11756281@1796532676.308621294 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532676.308621294
  LINK  player P1: https://hashscan.io/testnet/account/0.0.11756866
  TX    create player P2: 0.0.11756281@1796532676.359801937 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532676.359801937
  LINK  player P2: https://hashscan.io/testnet/account/0.0.11756867
  TX    seed POT with 10.00 spike DIAM: 0.0.11756677@1796532678.325618437 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532678.325618437
  --- primary design: 20% to POT, sells to the desk
  TX    primary design: 20% to POT, sells to the desk (a) HOUSE -> P1 100.00 (buy shape): 0.0.11756677@1796532678.513619945 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532678.513619945
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  yes   (a) a transfer sent by HOUSE is not taxed
  TX    primary design: 20% to POT, sells to the desk (b) P1 -> DESK 50.00 (sell shape: to the sell desk): 0.0.11756677@1796532679.038885415 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532679.038885415
        deltas: from -5000, to 4000, POT 1000; assessed custom fees: 1000 units -> 0.0.11756678 (paid by 0.0.11756860)
  yes   (b) a player selling to the desk pays 1/5 to POT (expected 1000 units)
  TX    primary design: 20% to POT, sells to the desk (c) POT -> P1 1.00 (payout shape): 0.0.11756678@1796532681.168050075 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796532681.168050075
        deltas: from -100, to 100, POT -100; assessed custom fees: none
  yes   (c) a transfer sent by POT is not taxed
  TX    primary design: 20% to POT, sells to the desk (d) P1 -> P2 10.00 (player to player): 0.0.11756677@1796532680.183148671 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532680.183148671
        deltas: from -1000, to 800, POT 200; assessed custom fees: 200 units -> 0.0.11756678 (paid by 0.0.11756867)
  yes   (d) a player-to-player transfer is taxed
  TX    observe: P1 -> HOUSE 10.00 (a sell straight to the treasury): 0.0.11756677@1796532682.389987580 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532682.389987580
        deltas: from -1000, to 1000, POT 0; assessed custom fees: none
  yes   a transfer into HOUSE (the treasury) is untaxed, which is why sells go to the desk
  TX    observe: DESK -> HOUSE 10.00 (sweep back to the treasury): 0.0.11756677@1796532684.964256378 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532684.964256378
        deltas: from -1000, to 1000, POT 0; assessed custom fees: none
  yes   a sweep from the desk back to HOUSE is untaxed
  PASS  PRP §4.2 holds with the sell desk: HOUSE and POT untaxed; sells to the desk and player transfers taxed to POT
--- S1 transaction IDs (10):
  0.0.11756281@1796532677.822480516  SUCCESS  create S1 spike token
  0.0.11756281@1796532676.308621294  SUCCESS  create player P1
  0.0.11756281@1796532676.359801937  SUCCESS  create player P2
  0.0.11756677@1796532678.325618437  SUCCESS  seed POT with 10.00 spike DIAM
  0.0.11756677@1796532678.513619945  SUCCESS  primary design: 20% to POT, sells to the desk (a) HOUSE -> P1 100.00 (buy shape)
  0.0.11756677@1796532679.038885415  SUCCESS  primary design: 20% to POT, sells to the desk (b) P1 -> DESK 50.00 (sell shape: to the sell desk)
  0.0.11756678@1796532681.168050075  SUCCESS  primary design: 20% to POT, sells to the desk (c) POT -> P1 1.00 (payout shape)
  0.0.11756677@1796532680.183148671  SUCCESS  primary design: 20% to POT, sells to the desk (d) P1 -> P2 10.00 (player to player)
  0.0.11756677@1796532682.389987580  SUCCESS  observe: P1 -> HOUSE 10.00 (a sell straight to the treasury)
  0.0.11756677@1796532684.964256378  SUCCESS  observe: DESK -> HOUSE 10.00 (sweep back to the treasury)
=== S1 RESULT: PASS (the sell-desk design holds, no fallback needed)
```

## `pnpm spike:s3` with the sell desk (exit 0)

```

> shark-bluff@ spike:s3 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s3-atomic-swap.ts

=== S3: atomic HBAR <-> token swap signed by two parties (PRP §4.1)
  TX    create S3 spike token: 0.0.11756281@1796532688.430734505 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532688.430734505
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756870
  TX    create player P: 0.0.11756281@1796532690.551652119 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532690.551652119
  LINK  player P: https://hashscan.io/testnet/account/0.0.11756871
  TX    buy: P 1 HBAR <-> HOUSE 10.00 DIAM: 0.0.11756677@1796532691.055699942 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532691.055699942
  PASS  buy settles both legs in one transaction (SUCCESS)
  PASS  buy: P pays exactly the price; HOUSE pays the network fee (P HBAR delta -100000000 tinybars)
  PASS  buy: P receives the tokens
  TX    sell: P 10.00 DIAM -> DESK, HOUSE 0.5 HBAR -> P: 0.0.11756677@1796532691.667528238 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532691.667528238
  PASS  sell settles both legs in one transaction (SUCCESS)
  PASS  sell: P receives exactly the refund
  PASS  sell: exit tax 1/5 assessed to POT inside the swap (200 -> 0.0.11756678)
  PASS  sell: the desk receives the tokens net of tax
  TX    sell without the player signature: 0.0.11756677@1796532690.655270354 [INVALID_SIGNATURE]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532690.655270354
  PASS  a swap missing the player signature is rejected (INVALID_SIGNATURE)
  TX    buy that P cannot afford: 0.0.11756677@1796532694.617249668 [INSUFFICIENT_ACCOUNT_BALANCE]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532694.617249668
  PASS  an unaffordable swap fails as a whole (INSUFFICIENT_ACCOUNT_BALANCE)
--- S3 transaction IDs (6):
  0.0.11756281@1796532688.430734505  SUCCESS  create S3 spike token
  0.0.11756281@1796532690.551652119  SUCCESS  create player P
  0.0.11756677@1796532691.055699942  SUCCESS  buy: P 1 HBAR <-> HOUSE 10.00 DIAM
  0.0.11756677@1796532691.667528238  SUCCESS  sell: P 10.00 DIAM -> DESK, HOUSE 0.5 HBAR -> P
  0.0.11756677@1796532690.655270354  INVALID_SIGNATURE  sell without the player signature
  0.0.11756677@1796532694.617249668  INSUFFICIENT_ACCOUNT_BALANCE  buy that P cannot afford
=== S3 RESULT: PASS (atomic two-party swaps work)
```

## `pnpm spike:s4` with the sell desk (exit 0)

```

> shark-bluff@ spike:s4 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s4-fee-schedule.ts

=== S4: clear and restore the fee schedule (PRP §4.9)
  TX    create S4 spike token: 0.0.11756281@1796532697.076431337 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532697.076431337
  LINK  spike token: https://hashscan.io/testnet/token/0.0.11756874
  TX    create player P: 0.0.11756281@1796532694.157220208 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796532694.157220208
  LINK  player P: https://hashscan.io/testnet/account/0.0.11756875
  TX    seed: HOUSE -> P 100.00: 0.0.11756677@1796532696.742015338 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532696.742015338
        deltas: from -10000, to 10000, POT 0; assessed custom fees: none
  PASS  the token starts with the exit tax (fractional 1/5 -> 0.0.11756678 (UNKNOWN (false), allCollectorsAreExempt=false))
  TX    clear the fee schedule (cash-out window opens): 0.0.11756677@1796532699.477454761 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532699.477454761
  PASS  the fee schedule is empty (no fees)
  TX    P -> DESK 10.00 during cash-out: 0.0.11756677@1796532700.739280568 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.739280568
        deltas: from -1000, to 1000, POT 0; assessed custom fees: none
  PASS  no tax during the cash-out window (SUCCESS)
  TX    restore the exit tax (cash-out window closes): 0.0.11756677@1796532700.056521762 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.056521762
  PASS  the fee schedule is restored (fractional 1/5 -> 0.0.11756678 (UNKNOWN (false), allCollectorsAreExempt=false))
  TX    P -> DESK 10.00 after restore: 0.0.11756677@1796532700.839952555 [SUCCESS]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796532700.839952555
        deltas: from -1000, to 800, POT 200; assessed custom fees: 200 units -> 0.0.11756678 (paid by 0.0.11756860)
  PASS  the tax applies again after restore (expected 200 units to POT)
--- S4 transaction IDs (7):
  0.0.11756281@1796532697.076431337  SUCCESS  create S4 spike token
  0.0.11756281@1796532694.157220208  SUCCESS  create player P
  0.0.11756677@1796532696.742015338  SUCCESS  seed: HOUSE -> P 100.00
  0.0.11756677@1796532699.477454761  SUCCESS  clear the fee schedule (cash-out window opens)
  0.0.11756677@1796532700.739280568  SUCCESS  P -> DESK 10.00 during cash-out
  0.0.11756677@1796532700.056521762  SUCCESS  restore the exit tax (cash-out window closes)
  0.0.11756677@1796532700.839952555  SUCCESS  P -> DESK 10.00 after restore
=== S4 RESULT: PASS (fee schedule cleared and restored)
```

## `pnpm test` after the sell-desk change (exit 0), full output

```

> shark-bluff@ test /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present test && tsx --test scripts/lib/*.test.ts

Scope: 5 of 6 workspace projects
packages/core test$ tsx --test test/*.test.ts
packages/ens test$ tsx --test test/*.test.ts
packages/hedera test$ tsx --test test/*.test.ts
packages/core test: ✔ floor and ceil division round in the stated direction (1.243848ms)
packages/core test: ✔ isqrt is the exact integer square root, even past 2^53 (0.372384ms)
packages/core test: ✔ decimal strings parse to exact reduced ratios (58.199635ms)
packages/core test: ✔ env values parse to exact tinybar ratios (1.93578ms)
packages/core test: ✔ buy and sell closed forms match numeric integration of p(s) = P0 + K·s (65.767424ms)
packages/core test: ✔ tokens-for-HBAR matches the closed form Δ = (−a + sqrt(a² + 2KX)) / K (4.306053ms)
packages/core test: ✔ rounding: players are charged up and paid down, never the other way (1.8687ms)
packages/core test: ✔ maxUnitsForBudget is exactly the largest affordable amount (0.390213ms)
packages/core test: ✔ PRP defaults: worked buy and sell examples (0.642446ms)
packages/core test: ✔ exit tax rounds down like Hedera fractional fees (0.16598ms)
packages/core test: ✔ out-of-range inputs are rejected (0.412103ms)
packages/core test: ✔ cash-out window: with NO_TAX a sell pays no tax and HOUSE receives every token (0.249735ms)
packages/core test: ✔ PRP §7 keys, exactly (1.523135ms)
packages/core test: ✔ profile records: role and Hedera account for everyone; url only when known (0.223477ms)
packages/core test: ✔ stat records are plain decimal strings; the Shark PnL keeps its sign (0.390128ms)
packages/core test: ✔ ENSIP-26 agent records for the Shark (55.493834ms)
packages/core test: ✔ FORFEIT_MODE 'all' zeroes unpaid points on any outflow (6.450721ms)
packages/core test: ✔ FORFEIT_MODE 'proportional' keeps unpaid × (1 − sent / balance_before), rounded down (0.218958ms)
packages/core test: ✔ sending nothing forfeits nothing (0.163662ms)
packages/core test: ✔ an outflow resets the streak to now, or clears it when the balance empties (0.45644ms)
packages/core test: ✔ the sell modal text matches PRP §4.4 exactly (0.337228ms)
packages/core test: ✔ lock durations: 5% / 15% / 30% of the round in fast mode, 1 h / 6 h / 24 h live (1.533235ms)
packages/core test: ✔ a lock must end at least CASHOUT_BUFFER seconds before round end (0.431278ms)
packages/core test: ✔ offer acceptance: tax to POT out of the tokens sent, HBAR for every token sent (1.748139ms)
packages/core test: ✔ offer payment rounds down and inputs are validated (198.237555ms)
packages/core test: ✔ pro-rata payout in integer units, remainder to the top scorer (2.110526ms)
packages/core test: ✔ zero-point players get nothing; an empty pot or no points pays nothing (0.223872ms)
packages/core test: ✔ payout batches respect the transfer-list size (0.527073ms)
packages/core test: ✔ the payout hash commits to the round, the pot and every line, in order (6.266247ms)
packages/core test: ✔ posted payout lines can be checked against the pro-rata split (1.008987ms)
packages/core test: ✔ streak multiplier tiers at 10% / 30% / 60% of ROUND_SECONDS (5.341657ms)
packages/core test: ✔ accrual across tier boundaries integrates each tier separately (2.009264ms)
packages/core test: ✔ lock multiplier stacks with the streak and the total is capped at 6.0 (0.260978ms)
packages/core test: ✔ settle clamps accrual to the round window and tracks the best streak (0.311656ms)
packages/core test: ✔ inflow starts a streak from zero but never resets a running one (0.209607ms)
packages/core test: ✔ next tier time, points rate and flat bonuses (0.282218ms)
packages/core test: ✔ Shark trades are capped at 10% of its tokens (dump) or HBAR (buy) per tick (21.185565ms)
packages/core test: ✔ PnL against the round-start baseline, valued at the spot price (0.443723ms)
packages/core test: ✔ round-start funding only tops up to the target (0.480895ms)
packages/core test: ✔ plan commit/reveal: the revealed plan must hash to the commit (4.122987ms)
packages/core test: ✔ loyal-holder tips: streak multiplier >= 2.0, with the exact PRP §4.8 text (0.223805ms)
packages/core test: ✔ sha256Hex matches the standard test vectors and node:crypto (1.962698ms)
packages/core test: ✔ canonical JSON sorts keys, drops undefined and refuses non-JSON values (0.727708ms)
packages/core test: ✔ snapshot commit/reveal round-trips and detects tampering (1.778797ms)
packages/core test: ✔ snapshot times are drawn within [0.05, 0.95] × ROUND_SECONDS and sorted (3.212541ms)
packages/core test: ✔ a crash starts at an 8% drop from the trailing 60 s max (3.777963ms)
packages/core test: ✔ prices older than the lookback window do not count (0.269238ms)
packages/core test: ✔ the price in effect when the window opens counts (prices are a step function) (0.192008ms)
packages/core test: ✔ one crash at a time, then a cooldown after it closes (0.747515ms)
packages/core test: ✔ survivors held MIN_HOLD at crash start and had no outflow in the window (0.339209ms)
packages/core test: ✔ hbarToTinybars parses decimal HBAR exactly (1.938557ms)
packages/core test: ✔ diamToUnits parses the PRP supply (10,000,000.00 DIAM) exactly (0.246433ms)
packages/core test: ✔ parseUnits stays exact beyond 2^53 (int64 max) (0.600961ms)
packages/core test: ✔ parseUnits rejects malformed, negative and over-precise input (2.780462ms)
packages/core test: ✔ formatUnits renders integers without floats or trailing zeros (0.410838ms)
packages/core test: ✔ parse and format round-trip (0.297392ms)
packages/core test: ℹ tests 56
packages/core test: ℹ suites 0
packages/core test: ℹ pass 56
packages/core test: ℹ fail 0
packages/core test: ℹ cancelled 0
packages/core test: ℹ skipped 0
packages/core test: ℹ todo 0
packages/core test: ℹ duration_ms 1374.760057
packages/core test: Done
packages/hedera test: ✔ exit tax: 20% fractional fee to POT with netOfTransfers=false (Inclusive) (1.704205ms)
packages/hedera test: ✔ fallback 1 adds a 1-unit fixed fee to HOUSE and exempts all collectors (0.661739ms)
packages/hedera test: ✔ DIAM token create keeps the PRP §4.1 parameters through serialization (16.121492ms)
packages/hedera test: ✔ atomic swap: one transaction carries the HBAR leg and the token leg (4.663458ms)
packages/hedera test: ✔ transfer legs must net to zero (0.653821ms)
packages/hedera test: ✔ fanOut builds a balanced payout list (0.975217ms)
packages/hedera test: ✔ scheduled unfreeze waits for expiry at the lock end and is paid by HOUSE (4.725487ms)
packages/hedera test: ✔ account create: START_HBAR in tinybars and one auto-association slot (2.603053ms)
packages/hedera test: ✔ toMirrorTxId converts SDK transaction IDs to the mirror REST form (0.426792ms)
packages/hedera test: ✔ parsePrivateKey: DER round-trip, raw hex needs a type, errors never echo the key (5.055678ms)
packages/hedera test: ✔ preset transaction IDs: generated for the payer, parsed back, valid start recovered (1.038056ms)
packages/hedera test: ✔ custodial keys: ED25519, DER round-trip, public key derivable from the private key (3.914361ms)
packages/hedera test: ✔ a preset transaction ID survives freezing a trade transfer (0.983638ms)
packages/hedera test: ✔ HCS messages: one chunk to the deployment topic; oversize messages are refused (2.449673ms)
packages/hedera test: ✔ fee schedule updates: an empty list clears the exit tax; the restore carries the 20% fee to POT (1.50074ms)
packages/hedera test: ✔ freeze and unfreeze target one account relationship with DIAM (1.407513ms)
packages/hedera test: ✔ mirror IDs convert back to the SDK form, including scheduled transactions (0.307632ms)
packages/hedera test: ✔ token movements: the net change of one account per successful transaction (3.920546ms)
packages/hedera test: ℹ tests 18
packages/hedera test: ℹ suites 0
packages/hedera test: ℹ pass 18
packages/hedera test: ℹ fail 0
packages/hedera test: ℹ cancelled 0
packages/hedera test: ℹ skipped 0
packages/hedera test: ℹ todo 0
packages/hedera test: ℹ duration_ms 2949.967332
packages/hedera test: Done
packages/ens test: ✔ dnsEncode produces length-prefixed labels after ENSIP-15 normalization (200.327641ms)
packages/ens test: ✔ normalizeName rejects names that fail ENS normalization (0.75862ms)
packages/ens test: ✔ encodeSetTexts emits one setText(bytes,string,string) call per record (4.110283ms)
packages/ens test: ✔ one multicall carries every setText for one name (206.717404ms)
packages/ens test: ✔ the hash of a signed transaction is known before it is sent (write-ahead) (60.29696ms)
packages/ens test: ℹ tests 5
packages/ens test: ℹ suites 0
packages/ens test: ℹ pass 5
packages/ens test: ℹ fail 0
packages/ens test: ℹ cancelled 0
packages/ens test: ℹ skipped 0
packages/ens test: ℹ todo 0
packages/ens test: ℹ duration_ms 3859.461395
packages/ens test: Done
apps/server test$ tsx --test test/*.test.ts
apps/web test$ tsx --test test/*.test.ts
apps/web test: ✔ the web reads exactly the record keys the server writes (1.143635ms)
apps/web test: ✔ badges follow the live record values; missing or malformed values give no badge (0.977788ms)
apps/web test: ✔ canonical JSON matches core on nested, unordered and unicode input (1.803941ms)
apps/web test: ✔ WebCrypto sha256 and commits match core (11.881901ms)
apps/web test: ✔ payout hash and the pro-rata check match core (2.087344ms)
apps/web test: ℹ tests 5
apps/web test: ℹ suites 0
apps/web test: ℹ pass 5
apps/web test: ℹ fail 0
apps/web test: ℹ cancelled 0
apps/web test: ℹ skipped 0
apps/web test: ℹ todo 0
apps/web test: ℹ duration_ms 1058.094051
apps/web test: Done
apps/server test: ✔ join: a handle becomes one funded custodial account and an httpOnly session (11772.779158ms)
apps/server test: ✔ join: invalid, reserved and already-taken (after normalization) handles are refused (32.713879ms)
apps/server test: ✔ join: repeated clicks and retries of one attempt create exactly one account (169.15228ms)
apps/server test: ✔ session restore: the cookie brings the player back after a reload; nothing without it (36.959505ms)
apps/server test: ✔ join failure: a Hedera rejection frees the handle; a new attempt succeeds (42.716522ms)
apps/server test: ✔ join timeout after execution: pending, then recovery finishes it from the receipt (203.941985ms)
apps/server test: ✔ join timeout before execution: recovery fails it once the transaction can no longer execute (62.023755ms)
apps/server test: ✔ join rate limit: per network address, counting only attempts that create accounts (506.798406ms)
apps/server test: ✔ chain not configured: join answers 503 and state still works (46.641984ms)
apps/server test: ✔ admin: round start/end require the admin token (8.195949ms)
apps/server test: ✔ buy: one atomic swap; balances, ledger and the streak update; points accrue (94.073987ms)
apps/server test: ✔ sell: the dry run shows the exact PRP §4.4 text; the sell pays 20% to POT and forfeits points (66.288412ms)
apps/server test: ✔ trades are validated before anything is signed (16.995103ms)
apps/server test: ✔ a rejected trade changes nothing; a timed-out one is reconciled exactly once (121.12292ms)
apps/server test: ✔ SSE: full state on connect, then a diff with the trade (85.034624ms)
apps/server test: ✔ no response ever exposes keys, sealed keys, session hashes or secrets (33.199679ms)
apps/server test: ✔ buy cost helper agrees with the server (sanity check of the shared core) (0.193981ms)
apps/server test: ✔ Supabase session pooler URL with a CA certificate: verify-full TLS, decoded credentials (8.869524ms)
apps/server test: ✔ connection modes are detected from host and port (0.23599ms)
apps/server test: ✔ Supabase without a CA certificate is refused (0.708084ms)
apps/server test: ✔ TLS can only be disabled for a local database (0.360186ms)
apps/server test: ✔ TLS options in the URL are refused (pg would let them override ours) (0.219952ms)
apps/server test: ✔ malformed or missing DATABASE_URL is refused without echoing it (1.674263ms)
apps/server test: ✔ an unreadable or non-PEM CA file is refused (0.781348ms)
apps/server test: ✔ DATABASE_CA_CERT may hold the PEM itself (hosts without secret files), with or without escaped newlines (0.445219ms)
apps/server test: ✔ the repo has at least one well-formed migration (9908.297025ms)
apps/server test: ✔ pending migrations are reported before the first run (153.341631ms)
apps/server test: ✔ migrations apply in version order and are recorded (535.889084ms)
apps/server test: ✔ a second run applies nothing (38.482151ms)
apps/server test: ✔ Data API roles have no access to the private schema (12.127515ms)
apps/server test: ✔ an applied migration that was edited is refused, and nothing changes (16.198832ms)
apps/server test: ✔ BIGINT values round-trip exactly as bigint (beyond 2^53) (7.295953ms)
apps/server test: ✔ bigint parameters are sent without precision loss (3.479244ms)
apps/server test: ✔ Data API roles have no privileges on any app table (second barrier) (3.424215ms)
apps/server test: ✔ a join only queues the profile records: nothing is sent during the join (12031.539588ms)
apps/server test: ✔ the worker stores the hash before broadcasting, then confirms from the receipt (152.384364ms)
apps/server test: ✔ one transaction in flight; later records for a name merge into one pending multicall (161.606449ms)
apps/server test: ✔ round end: every player of the round and the Shark get their stats, one multicall per name (267.706756ms)
apps/server test: ✔ failures: a reverted simulation retries then fails; a reverted or unmined transaction is handled (304.278455ms)
apps/server test: ✔ backfill queues players who joined before ENS writes; no response exposes a key (7.533667ms)
apps/server test: ✔ handles are ENS-normalized (ENSIP-15) single labels (528.280031ms)
apps/server test: ✔ invalid handles are rejected with a reason (4.197703ms)
apps/server test: ✔ system names and the bot namespace are reserved, also after normalization (2.704656ms)
apps/server test: ✔ Claude request: strict tools, at most one call, low effort, cached system prompt, refusal fallback (10589.451349ms)
apps/server test: ✔ Claude response: one tool call becomes {tool, ...input}; refusals, truncation and text replies become no call (0.912368ms)
apps/server test: ✔ Claude provider: SDK errors become a reason, never an exception (1.492757ms)
apps/server test: ✔ OpenAI request and response: the same strict tools, exactly one required call (0.572168ms)
apps/server test: ✔ LLM config: Claude Opus 5.5 by default; OpenAI needs a model and a key; scripted needs nothing (4.187586ms)
apps/server test: ✔ the LLM Shark plans and dumps through the same validated, clamped executor (126.417589ms)
apps/server test: ✔ invalid output and provider failures become waits; the model’s own wait reasons stay off HCS (67.168046ms)
apps/server test: ✔ rumors need the pattern filter and the LLM self-check; a failed check drops the rumor (148.947002ms)
apps/server test: ✔ a plan ends at its horizon; the model sees public facts and its own plan, never a secret (20.194552ms)
apps/server test: ✔ bot handles carry their persona (2.089217ms)
apps/server test: ✔ paper sells everything on any 5% dip from the last minute high (0.38701ms)
apps/server test: ✔ diamond never sells, even in a crash (0.233835ms)
apps/server test: ✔ herd follows the majority of the last minute; swing trades at random (0.273606ms)
apps/server test: ✔ bots keep 1 HBAR in reserve and never sell more than they hold (41.283762ms)
apps/server test: ✔ admin bots: custodial bot players labeled bot, funded like people, admin only (10483.335471ms)
apps/server test: ✔ round start: the Shark is topped up in one transfer; the snapshot commit goes to HCS (1160.683427ms)
apps/server test: ✔ the Shark commits its plan to HCS before dumping; dumps are taxed and capped at 10% per tick; a crash opens (370.524588ms)
apps/server test: ✔ crash close: holders who sent nothing get the survivor bonus; sellers and small holders do not (149.803201ms)
apps/server test: ✔ offers: the top-streak player gets one; accepting is one atomic, taxed transfer that forfeits points (98.574123ms)
apps/server test: ✔ offers: decline, the 3-per-player limit, and expiry (141.90633ms)
apps/server test: ✔ invalid tool calls are logged as waits, and the Shark buys back after the horizon (86.211438ms)
apps/server test: ✔ snapshots: each committed time pays holders of >= MIN_HOLD once and is logged on HCS (119.619162ms)
apps/server test: ✔ round end: the snapshot reveal recomputes to the commit; the Shark result is recorded (82.485785ms)
apps/server test: ✔ a second round tops the Shark up only by what it is missing; bots trade through the normal path (70.373302ms)
apps/server test: ✔ recovery settles an unknown Shark dump and an unknown HCS message exactly once (69.535389ms)
apps/server test: ✔ no response exposes the snapshot secret, plan salts, keys or session hashes (1.547013ms)
apps/server test: ✔ locks: a freeze on Hedera, a scheduled unfreeze at the lock end, and the lock on HCS (5923.02472ms)
apps/server test: ✔ the lock multiplier counts from the freeze to the lock end; the scheduled unfreeze is confirmed (63.837107ms)
apps/server test: ✔ fallbacks: no schedule, or a schedule that never runs, and the server unfreezes at the lock end (109.539362ms)
apps/server test: ✔ tips: when a planned action runs, only loyal holders (streak >= 2.0x) see the Shark’s intent (106.038997ms)
apps/server test: ✔ round end: final points, a pro-rata POT payout in batches, round_end on HCS, then the exit tax is waived (143.505588ms)
apps/server test: ✔ cash-out window: sells are tax-free and keep final points; buys, locks and a new round wait (19.273319ms)
apps/server test: ✔ the window closes: the 20% exit tax is restored and the next round can start (54.329878ms)
apps/server test: ✔ Verify API: every commitment of round 1 recomputes; round 2 secrets are not served before their reveal (32.869041ms)
apps/server test: ✔ an early end unfreezes open locks at once, so payouts reach them; points stop at the end (207.736489ms)
apps/server test: ✔ recovery: an unconfirmed fee restore and an unconfirmed freeze are applied exactly once (97.833562ms)
apps/server test: ✔ mirror reconciliation: a transfer the server did not make is recorded, forfeits points and fixes the balance (42.9733ms)
apps/server test: ✔ no response exposes keys, sealed keys, session hashes or an unrevealed salt (2.026323ms)
apps/server test: ✔ every scripted rumor passes the filter and gets the [in-game] prefix (282.724652ms)
apps/server test: ✔ real people, companies, tokens, links and real-world claims are dropped (0.330688ms)
apps/server test: ✔ harassment, naming players, oversize and control characters are dropped (1.513602ms)
apps/server test: ✔ scripted Shark: plan → dump until 5–8% lower → rumor → offers → hold → buy back (3.605337ms)
apps/server test: ✔ near the end of a round the Shark plans a real exit without offers or a buy-back (0.232207ms)
apps/server test: ✔ tool calls are validated; anything invalid becomes wait (6.400379ms)
apps/server test: ✔ AES-256-GCM: seal/open round-trips and the ciphertext reveals nothing (2.283325ms)
apps/server test: ✔ AES-256-GCM: wrong key, wrong AAD (another row) or tampering all fail without leaking (2.146629ms)
apps/server test: ✔ session tokens: 256-bit random, only the sha256 is stored (2.94232ms)
apps/server test: ✔ session cookie: httpOnly + SameSite=Lax always, Secure in production (0.392244ms)
apps/server test: ✔ cookie parsing accepts only a well-formed session token (0.427252ms)
apps/server test: ✔ secretsEqual compares in constant time across lengths (0.39809ms)
apps/server test: ℹ tests 93
apps/server test: ℹ suites 0
apps/server test: ℹ pass 93
apps/server test: ℹ fail 0
apps/server test: ℹ cancelled 0
apps/server test: ℹ skipped 0
apps/server test: ℹ todo 0
apps/server test: ℹ duration_ms 23375.845933
apps/server test: Done
✔ replaces keys in place, keeps other lines, appends new keys, mode 0600 (4.746646ms)
✔ creates the file when absent (0.905667ms)
✔ refuses values that would not survive dotenv parsing, without writing (1.042915ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 291.350214
```

## `pnpm typecheck` (exit 0)

```

> shark-bluff@ typecheck /Users/yousonghou/Desktop/SharkBluff
> pnpm -r --if-present typecheck && tsc --noEmit -p tsconfig.json

Scope: 5 of 6 workspace projects
packages/core typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
packages/hedera typecheck$ tsc --noEmit -p tsconfig.json
packages/ens typecheck$ tsc --noEmit -p tsconfig.json
packages/hedera typecheck: Done
packages/core typecheck: Done
packages/ens typecheck: Done
apps/server typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck$ tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json
apps/web typecheck: Done
apps/server typecheck: Done
```

## `pnpm build` (exit 0)

```

> shark-bluff@ build /Users/yousonghou/Desktop/SharkBluff
> pnpm --filter @shark-bluff/web build


> @shark-bluff/web@0.0.0 build /Users/yousonghou/Desktop/SharkBluff/apps/web
> vite build

vite v8.4.0 building client environment for production...
transforming...
[plugin rolldown:vite-resolve] Module "node:worker_threads" has been externalized for browser compatibility, imported by "/Users/yousonghou/Desktop/SharkBluff/node_modules/.pnpm/ox@0.14.67_typescript@7.0.2_zod@4.6.7/node_modules/ox/_esm/tempo/internal/virtualMasterPool.js". See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.
✓ 1391 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                      0.39 kB │ gzip:   0.27 kB
dist/assets/index-DsSzZBYj.css      20.68 kB │ gzip:   4.68 kB
dist/assets/secp256k1-Bcm3F0tD.js    0.05 kB │ gzip:   0.07 kB
dist/assets/ccip-BzkTByfD.js         4.40 kB │ gzip:   1.94 kB
dist/assets/index-CFvZGM3q.js      268.91 kB │ gzip:  82.58 kB
dist/assets/ensClient-umW3UDq9.js  312.17 kB │ gzip: 112.56 kB

✓ built in 352ms
```

## The two ad-hoc experiment scripts (not committed)

They ran from the session scratchpad and import the repository's modules by absolute path.

### `s1-exclusive.mts`

```ts
// Ad-hoc experiment (not committed): S1 failed because, with netOfTransfers=false,
// a fractional fee is charged to the RECEIVER, and HOUSE (the treasury) is exempt.
// Candidate fix: netOfTransfers=true (FeeAssessmentMethod.Exclusive, the SENDER pays on
// top of the transfer) with 1/4 of the amount sent, which is 20% of what leaves the player.
// Runs on a throwaway token; never touches TOKEN_ID.
import { CustomFractionalFee, FeeAssessmentMethod } from '/Users/yousonghou/Desktop/SharkBluff/packages/hedera/node_modules/@hiero-ledger/sdk/lib/index.js';
import { buildFeeScheduleUpdate, buildTransfer, describeFees, submit, tokenInfo } from '/Users/yousonghou/Desktop/SharkBluff/packages/hedera/src/index.ts';
import { Spike } from '/Users/yousonghou/Desktop/SharkBluff/scripts/spikes/harness.ts';
import { createSpikeToken, createTempPlayer, moveTokens, spikeContext } from '/Users/yousonghou/Desktop/SharkBluff/scripts/spikes/fixtures.ts';

const spike = new Spike('S1x', 'exit tax with netOfTransfers=true (sender pays), 1/4 of the amount sent');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const POT = ctx.pot.accountId;

  const tokenId = await createSpikeToken(s, ctx, 'S1x');
  const fee = new CustomFractionalFee()
    .setNumerator(1)
    .setDenominator(4)
    .setAssessmentMethod(FeeAssessmentMethod.Exclusive)
    .setFeeCollectorAccountId(POT)
    .setAllCollectorsAreExempt(false);
  s.require('fee schedule -> fractional 1/4, netOfTransfers=true, to POT', await submit(ctx.houseClient, buildFeeScheduleUpdate(tokenId, [fee]), { signers: [ctx.pot.privateKey] }));
  s.log(`      fees now: ${describeFees((await tokenInfo(ctx.houseClient, tokenId)).customFees).join('; ')}`);

  const p1 = await createTempPlayer(s, ctx, 'player P1');
  const p2 = await createTempPlayer(s, ctx, 'player P2');
  s.require('seed POT with 10.00', await submit(ctx.houseClient, buildTransfer({ token: { tokenId, moves: [{ accountId: HOUSE, amount: -1_000n }, { accountId: POT, amount: 1_000n }] } })));

  const common = { tokenId, potId: POT };
  const fees = (m: { fees: { collector: string | null; amount: bigint; payers: string[] }[] }) => m.fees.filter((f) => f.collector === POT);

  // (a) buy shape: HOUSE (treasury) sends.
  const a = await moveTokens(s, { ...common, label: '(a) HOUSE -> P1 100.00 (buy shape)', payer: ctx.houseClient, signers: [], from: HOUSE, to: p1.accountId, units: 10_000n });
  s.check('(a) a transfer sent by HOUSE is not taxed', a.ok && a.fees.length === 0);

  // (b) sell shape: P1 sends 40.00 to HOUSE; expect 10.00 more from P1 to POT (P1 -50.00 in all).
  const b = await moveTokens(s, { ...common, label: '(b) P1 -> HOUSE 40.00 (sell shape)', payer: ctx.houseClient, signers: [p1.privateKey], from: p1.accountId, to: HOUSE, units: 4_000n });
  const bFee = fees(b);
  s.check('(b) a sell to HOUSE is taxed 1/4 of the amount sent, to POT, paid by the player', b.ok && bFee.length === 1 && bFee[0]!.amount === 1_000n && bFee[0]!.payers.includes(p1.accountId), `fees ${JSON.stringify(bFee.map((f) => ({ ...f, amount: f.amount.toString() })))}`);

  // (c) payout shape: POT (collector) sends.
  const c = await moveTokens(s, { ...common, label: '(c) POT -> P1 1.00 (payout shape)', payer: ctx.potClient, signers: [], from: POT, to: p1.accountId, units: 100n });
  s.check('(c) a transfer sent by POT is not taxed', c.ok && c.fees.length === 0);

  // (d) player to player (also the offer shape: player -> SHARK).
  const d = await moveTokens(s, { ...common, label: '(d) P1 -> P2 8.00 (player to player)', payer: ctx.houseClient, signers: [p1.privateKey], from: p1.accountId, to: p2.accountId, units: 800n });
  const dFee = fees(d);
  s.check('(d) a player-to-player transfer is taxed, paid by the sender', d.ok && dFee.length === 1 && dFee[0]!.amount === 200n && dFee[0]!.payers.includes(p1.accountId));

  // P1 now holds 10000 - 5000 + 100 - 1000 = 4100 units.
  // (e) sending the whole balance as the amount must fail: the fee comes on top.
  const e = await moveTokens(s, { ...common, label: '(e) P1 -> HOUSE 41.00 = whole balance (fee on top)', payer: ctx.houseClient, signers: [p1.privateKey], from: p1.accountId, to: HOUSE, units: 4_100n });
  s.observe('(e) sending the whole balance fails (the sender must also cover the fee)', !e.ok, e.status);

  // (f) sell everything: amount 32.80 + fee 8.20 = 41.00.
  const f = await moveTokens(s, { ...common, label: '(f) P1 -> HOUSE 32.80 (sell everything)', payer: ctx.houseClient, signers: [p1.privateKey], from: p1.accountId, to: HOUSE, units: 3_280n });
  const fFee = fees(f);
  s.check('(f) selling everything works: amount 0.8 x balance, fee 0.2 x balance', f.ok && fFee.length === 1 && fFee[0]!.amount === 820n);

  // Rounding: 1/4 of 7 units = 1.75, of 3 units = 0.75.
  const g = await moveTokens(s, { ...common, label: '(g) P2 -> HOUSE 0.07 (rounding)', payer: ctx.houseClient, signers: [p2.privateKey], from: p2.accountId, to: HOUSE, units: 7n });
  s.observe(`(g) fee on 7 units: ${fees(g).map((x) => x.amount.toString()).join(',') || 'none'} (1 = rounds down, 2 = rounds up)`, g.ok);
  const h = await moveTokens(s, { ...common, label: '(h) P2 -> HOUSE 0.03 (rounding)', payer: ctx.houseClient, signers: [p2.privateKey], from: p2.accountId, to: HOUSE, units: 3n });
  s.observe(`(h) fee on 3 units: ${fees(h).map((x) => x.amount.toString()).join(',') || 'none'} (0/none = small sells escape the tax)`, h.ok);

  return 'netOfTransfers=true charges the sender; see the checks above';
});
```

### `s1-desk.mts`

```ts
// Ad-hoc experiment (not committed). Production fee (fractional 1/5 to POT, netOfTransfers=false).
// Option D: sells go to a DESK account that is neither the treasury nor a fee collector.
// Option B: a sell to HOUSE carries an explicit 1/5 leg to POT in the same transfer.
// Runs on a throwaway token; never touches TOKEN_ID.
import { buildTransfer, submit, tokenDelta, assessedFees, hashscan } from '/Users/yousonghou/Desktop/SharkBluff/packages/hedera/src/index.ts';
import { Spike } from '/Users/yousonghou/Desktop/SharkBluff/scripts/spikes/harness.ts';
import { createSpikeToken, createTempPlayer, moveTokens, spikeContext } from '/Users/yousonghou/Desktop/SharkBluff/scripts/spikes/fixtures.ts';

const spike = new Spike('S1d', 'exit tax via a sell desk (D) or an explicit POT leg (B)');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const POT = ctx.pot.accountId;
  const tokenId = await createSpikeToken(s, ctx, 'S1d');
  const p1 = await createTempPlayer(s, ctx, 'player P1');
  const desk = await createTempPlayer(s, ctx, 'sell desk DESK');
  const common = { tokenId, potId: POT };

  await moveTokens(s, { ...common, label: 'HOUSE -> P1 100.00 (buy)', payer: ctx.houseClient, signers: [], from: HOUSE, to: p1.accountId, units: 10_000n });

  // D1: player sells 50.00 to DESK: expect DESK +40.00, POT +10.00.
  const d1 = await moveTokens(s, { ...common, label: 'D1 P1 -> DESK 50.00 (sell to the desk)', payer: ctx.houseClient, signers: [p1.privateKey], from: p1.accountId, to: desk.accountId, units: 5_000n });
  const d1Fee = d1.fees.filter((f) => f.collector === POT);
  s.check('D1 a sell to the desk is taxed 1/5 to POT', d1.ok && d1Fee.length === 1 && d1Fee[0]!.amount === 1_000n && tokenDelta(d1.record!, tokenId, desk.accountId) === 4_000n);

  // D2: the desk sweeps its DIAM back to the treasury: expect no fee.
  const d2 = await moveTokens(s, { ...common, label: 'D2 DESK -> HOUSE 40.00 (sweep to the treasury)', payer: ctx.houseClient, signers: [desk.privateKey], from: desk.accountId, to: HOUSE, units: 4_000n });
  s.check('D2 the desk-to-treasury sweep is not taxed', d2.ok && d2.fees.length === 0);

  // D3: HBAR leg in the same transaction: P1 -> DESK 10.00 DIAM, HOUSE -> P1 0.1 HBAR (sell shape with refund).
  const sell = buildTransfer({
    token: { tokenId, moves: [{ accountId: p1.accountId, amount: -1_000n }, { accountId: desk.accountId, amount: 1_000n }] },
    hbar: [{ accountId: HOUSE, amount: -10_000_000n }, { accountId: p1.accountId, amount: 10_000_000n }],
  } as Parameters<typeof buildTransfer>[0]);
  const d3 = await submit(ctx.houseClient, sell, { signers: [p1.privateKey], record: true });
  s.tx('D3 atomic sell: P1 10.00 DIAM -> DESK, HOUSE 0.1 HBAR -> P1', d3);
  const d3Fee = d3.record ? assessedFees(d3.record, tokenId).filter((f) => f.collector === POT) : [];
  s.check('D3 the atomic sell (HBAR + DIAM legs) to the desk is taxed 1/5', d3.ok && d3Fee.length === 1 && d3Fee[0]!.amount === 200n);

  // B1: explicit legs to HOUSE and POT in one transfer: P1 -50.00, HOUSE +40.00, POT +10.00; expect no custom fee.
  const b1 = buildTransfer({
    token: { tokenId, moves: [{ accountId: p1.accountId, amount: -5_000n }, { accountId: HOUSE, amount: 4_000n }, { accountId: POT, amount: 1_000n }] },
  });
  const b1r = await submit(ctx.houseClient, b1, { signers: [p1.privateKey], record: true });
  s.tx('B1 P1 -50.00, HOUSE +40.00, POT +10.00 (explicit tax leg)', b1r);
  const b1Fees = b1r.record ? assessedFees(b1r.record, tokenId) : [];
  s.check(
    'B1 the explicit legs settle exactly, with no extra custom fee',
    b1r.ok && b1Fees.length === 0 && tokenDelta(b1r.record!, tokenId, HOUSE) === 4_000n && tokenDelta(b1r.record!, tokenId, POT) === 1_000n,
    `fees ${b1Fees.length}`,
  );
  s.link('desk account', hashscan.account('testnet', desk.accountId));
  return 'see the checks above';
});
```

## Later on 2026-12-06: the database, the core loop, round 1 and e2e

Each command ran through a wrapper that masks every secret from `.env.local` before printing. One
early run over-masked a non-secret value (`SHARK_START_TOKENS`, 20000), which the wrapper then stopped doing.

## `pnpm spike:s5` (exit 1): the RPC URL has no token

```

> shark-bluff@ spike:s5 /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/spikes/s5-ens-subname.ts

=== S5: ENS subname + text record on Sepolia (PRP §7)
  Sepolia via SEPOLIA_RPC_URL; Universal Resolver 0xeeeeeeee14d718c2b47d9923deab1335e144eeee
--- S5 transaction IDs (0):
=== S5 RESULT: FAIL (stopped: HTTP request failed.

Status: 401
URL: <SEPOLIA_RPC_URL masked>/
Request body: {"method":"eth_blockNumber"}

Details: "UNAUTHORIZED"
Version: viem@2.58.8)
 ELIFECYCLE  Command failed with exit code 1.
```

## Read-only ENS owner check (public RPC)

```
owner address: 0xaD609fDFEa6D40c9F3EDc24748a6E048Af36a349
Sepolia ETH: 0.3969084183090223
sharkbluff.eth resolver: 0x0000000000000000000000000000000000000000
sharkbluff.eth resolves to address: null
```

## `pnpm db:migrate` with the direct connection (exit 1)

```

> shark-bluff@ db:migrate /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-migrate.ts

target: supabase-direct db.qqrbjqcxdxyzjgdzsiwf.supabase.co:5432/postgres (tls verify-full, pool max 5)
FAIL: getaddrinfo ENOTFOUND db.qqrbjqcxdxyzjgdzsiwf.supabase.co
 ELIFECYCLE  Command failed with exit code 1.
```

## `pnpm db:migrate` with the session pooler (exit 0)

```

> shark-bluff@ db:migrate /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-migrate.ts

target: supabase-session-pooler aws-1-us-west-2.pooler.supabase.com:5432/postgres (tls verify-full, pool max 5)
  applied          202612032<SHARK_START_TOKENS masked>_private_schema.sql
  applied          20261204100000_core_loop.sql
  applied          20261204180000_shark_and_events.sql
  applied          20261204230000_locks_and_round_end.sql
  applied          202612051<SHARK_START_TOKENS masked>_ens_jobs.sql
PASS: 5 applied, 0 already applied
```

## `pnpm db:check` (exit 0)

```

> shark-bluff@ db:check /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/db-check.ts

target: supabase-session-pooler aws-1-us-west-2.pooler.supabase.com:5432/postgres (tls verify-full, pool max 5)
  PASS  connection mode (supabase-session-pooler)
  PASS  connect (591 ms)
  PASS  TLS encrypted and certificate verified (verify-full) (TLSv1.3)
  PASS  server version (17.12)
  PASS  BIGINT round-trips exactly as bigint
  PASS  migrations (all applied)
  PASS  anon has no access to schema sharkbluff
  PASS  authenticated has no access to schema sharkbluff
  PASS  service_role has no access to schema sharkbluff
  PASS  Data API refuses schema sharkbluff (HTTP 406, PGRST106 schema not exposed)
PASS
```

## `pnpm check:core-loop` (exit 0)

```

> shark-bluff@ check:core-loop /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/check-core-loop.ts

=== P1: core loop on testnet: join, buy, sell through the real server
{"level":40,"time":1796565404450,"pid":36534,"hostname":"ysongh","err":"Deprecated: AccountBalanceQuery is no longer supported. Use MirrorNodeAccountBalanceQuery or the mirror node REST API (GET /api/v1/accounts/{id}) to retrieve account balances.","msg":"shark: balance query failed; keeping the tracked HBAR"}
  TX    join: AccountCreate funded with START_HBAR: 0.0.11756281@1796565398.874874133 [ready]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796565398.874874133
  PASS  join returns a ready custodial account (200 0.0.11763360)
  join latency: 2384 ms end to end (server-measured 2250 ms)
  yes   join within the ~10 s target (2384 ms)
{"level":40,"time":1796565409237,"pid":36534,"hostname":"ysongh","err":"Deprecated: AccountBalanceQuery is no longer supported. Use MirrorNodeAccountBalanceQuery or the mirror node REST API (GET /api/v1/accounts/{id}) to retrieve account balances.","msg":"shark: balance query failed; keeping the tracked HBAR"}
  started round 1 so points accrue
  TX    buy: HBAR -> DIAM atomic swap: 0.0.11756677@1796565406.040797325 [200]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565406.040797325
  PASS  buy settles (71.39 DIAM for 0.99996966 HBAR)
  PASS  sell preview shows the PRP §4.4 text (Sell now and lose 60.181 pts and pay 7.13 DIAM tax to the pot.)
  TX    sell: DIAM -> HBAR atomic swap with exit tax: 0.0.11756677@1796565409.462551721 [200]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565409.462551721
  PASS  sell settles (35.69 DIAM)
  PASS  the record shows the predicted exit tax paid to POT (VERIFY S1, player-sent sell) (tax 7.13 DIAM, preview 7.13 DIAM)
--- P1 transaction IDs (3):
  0.0.11756281@1796565398.874874133  ready  join: AccountCreate funded with START_HBAR
  0.0.11756677@1796565406.040797325  200  buy: HBAR -> DIAM atomic swap
  0.0.11756677@1796565409.462551721  200  sell: DIAM -> HBAR atomic swap with exit tax
=== P1 RESULT: PASS (join 2384 ms; buy and sell settled on testnet)
Deprecated: AccountBalanceQuery is no longer supported. Use MirrorNodeAccountBalanceQuery or the mirror node REST API (GET /api/v1/accounts/{id}) to retrieve account balances.
Deprecated: AccountBalanceQuery is no longer supported. Use MirrorNodeAccountBalanceQuery or the mirror node REST API (GET /api/v1/accounts/{id}) to retrieve account balances.
```

## Settling round 1 (ad-hoc script, exit 0)

```
open round at start: 1 (live)
round 1 ended early (as POST /api/admin/round/end does)
no open round: settled, cash-out window closed
exit tax on DIAM: in force
chain operations (6):
  0.0.11756677@1796565769.516926716  success  hcs_message
  0.0.11756678@1796565771.045801065  success  payout
  0.0.11756677@1796565774.561350795  success  hcs_message
  0.0.11756677@1796565776.140771857  success  hcs_message
  0.0.11756677@1796565778.427416024  success  fee_waive
  0.0.11756677@1796565902.052107223  success  fee_restore
```

## Round status during e2e (read-only)

```
round 2: ended, started 322s ago, end -142s from now
round 1: ended, started 875s ago, end -508s from now
ens_jobs: pending=5, failed=2
```

## `START_HBAR=10 E2E_BOTS=4 pnpm e2e` (exit 1 at the ENS read-back)

```

> shark-bluff@ e2e /Users/yousonghou/Desktop/SharkBluff
> tsx scripts/e2e-testnet.ts

=== E2E: a fast round with bots on testnet through the real server
  the Shark runs in scripted mode; ENS writes on
{"level":40,"time":1796565952199,"pid":37247,"hostname":"ysongh","name":"p1-mxbwnm2h.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  bots: 4 (created 4)
{"level":40,"time":1796565957645,"pid":37247,"hostname":"ysongh","name":"bot-paper-1.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  PASS  a player joins with a funded custodial account (0.0.11763482)
  PASS  the player buys DIAM (142.62 DIAM)
{"level":40,"time":1796565962157,"pid":37247,"hostname":"ysongh","name":"bot-diamond-2.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  round 2 started: 180s, then a 120s cash-out window
{"level":40,"time":1796565966928,"pid":37247,"hostname":"ysongh","txId":"0.0.11756677@1796565961.796770486","status":"SCHEDULED_TRANSACTION_NOT_IN_WHITELIST","msg":"lock: scheduling the unfreeze failed; the server unfreezes at the lock end instead (PRP §4.5 fallback)"}
{"level":40,"time":1796565967235,"pid":37247,"hostname":"ysongh","name":"bot-swing-3.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  PASS  an S lock freezes the player on Hedera (0.0.11756677@1796565958.068630183)
  no    the unfreeze is scheduled on Hedera (S2) (server-timer fallback)
{"level":40,"time":1796565972166,"pid":37247,"hostname":"ysongh","name":"bot-herd-4.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796565977242,"pid":37247,"hostname":"ysongh","name":"e2e-mxbwzfjm.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796565982178,"pid":37247,"hostname":"ysongh","name":"p1-mxbwnm2h.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796565987248,"pid":37247,"hostname":"ysongh","name":"bot-paper-1.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796565992168,"pid":37247,"hostname":"ysongh","name":"bot-diamond-2.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796565997193,"pid":37247,"hostname":"ysongh","name":"bot-swing-3.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566002182,"pid":37247,"hostname":"ysongh","name":"bot-herd-4.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566007241,"pid":37247,"hostname":"ysongh","name":"e2e-mxbwzfjm.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566042192,"pid":37247,"hostname":"ysongh","name":"p1-mxbwnm2h.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566047240,"pid":37247,"hostname":"ysongh","name":"bot-paper-1.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566052269,"pid":37247,"hostname":"ysongh","name":"bot-diamond-2.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566057233,"pid":37247,"hostname":"ysongh","name":"bot-swing-3.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566062250,"pid":37247,"hostname":"ysongh","name":"bot-herd-4.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566067258,"pid":37247,"hostname":"ysongh","name":"e2e-mxbwzfjm.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566132261,"pid":37247,"hostname":"ysongh","name":"p1-mxbwnm2h.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566137252,"pid":37247,"hostname":"ysongh","name":"bot-paper-1.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566142245,"pid":37247,"hostname":"ysongh","name":"bot-diamond-2.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566147371,"pid":37247,"hostname":"ysongh","name":"bot-swing-3.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566152268,"pid":37247,"hostname":"ysongh","name":"bot-herd-4.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  PASS  a sell in the cash-out window pays no exit tax (200 tax 0)
{"level":40,"time":1796566157321,"pid":37247,"hostname":"ysongh","name":"shark.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566187332,"pid":37247,"hostname":"ysongh","name":"shark.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566247380,"pid":37247,"hostname":"ysongh","name":"e2e-mxbwzfjm.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566252351,"pid":37247,"hostname":"ysongh","name":"shark.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  PASS  the player sold during the cash-out window
  PASS  the exit tax was waived and restored
  PASS  the lock ended with a confirmed unfreeze (timer)
  no    the network ran the scheduled unfreeze (S2) (timer)
  payouts: 5 paid
  PASS  every payout transfer succeeded
  PASS  the snapshot reveal hashes to the commit
  PASS  every Shark plan reveal hashes to its commit (1 plans)
  PASS  the payout list hashes to round_end and splits the pot pro rata
  PASS  round_end is on HCS (seq 23)
  round_end: {"endMs":"1796566140092","paid":5,"parts":1,"payoutHash":"f67f6c13e90a908b621fb38de5cfe0be3009dc5c3a833d74afde5b19373b5825","potDiam":"1400.85","potUnits":"140085","roundId":"2","scored":5,"sharkBeatCrowd":false,"sharkPnlHbar":"-28.63134569","snapshotCommit":"f86ce87e5c89786ac47c177f3a5a6bc085f7334031e7282c4fb904fcbd477b8a","startMs":"1796565960092","type":"round_end","winners":5}
  HCS messages this round: 19 (sha256 of the log 635b70629a2b4cfd…)
  LINK  topic: https://hashscan.io/testnet/topic/0.0.11756682
{"level":40,"time":1796566277348,"pid":37247,"hostname":"ysongh","name":"p1-mxbwnm2h.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566282386,"pid":37247,"hostname":"ysongh","name":"bot-paper-1.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566287379,"pid":37247,"hostname":"ysongh","name":"bot-diamond-2.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566292356,"pid":37247,"hostname":"ysongh","name":"bot-swing-3.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566297388,"pid":37247,"hostname":"ysongh","name":"bot-herd-4.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566342401,"pid":37247,"hostname":"ysongh","name":"shark.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566367412,"pid":37247,"hostname":"ysongh","name":"e2e-mxbwzfjm.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
{"level":40,"time":1796566462581,"pid":37247,"hostname":"ysongh","name":"shark.sharkbluff.eth","err":"HTTP request failed.","msg":"ens: could not prepare the records transaction (simulation or RPC); will retry"}
  PASS  ENS record writes drained (one multicall per name) (0 still open)
  TX    account_create: 0.0.11756281@1796565943.585746722 [success]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796565943.585746722
  TX    account_create: 0.0.11756281@1796565945.457768130 [success]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796565945.457768130
  TX    account_create: 0.0.11756281@1796565948.099199578 [success]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796565948.099199578
  TX    account_create: 0.0.11756281@1796565947.498406373 [success]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796565947.498406373
  TX    account_create: 0.0.11756281@1796565948.248820759 [success]
        https://hashscan.io/testnet/transaction/0.0.11756281@1796565948.248820759
  TX    buy: 0.0.11756677@1796565954.259123654 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565954.259123654
  TX    hcs_message: 0.0.11756677@1796565953.822087179 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565953.822087179
  TX    lock: 0.0.11756677@1796565958.068630183 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565958.068630183
  TX    unlock_schedule: 0.0.11756677@1796565961.796770486 [failed]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565961.796770486
  TX    hcs_message: 0.0.11756677@1796565959.303973909 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565959.303973909
  TX    hcs_message: 0.0.11756679@1796565960.751140322 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796565960.751140322
  TX    unlock: 0.0.11756677@1796565970.751179633 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565970.751179633
  TX    hcs_message: 0.0.11756677@1796565968.133268636 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565968.133268636
  TX    buy: 0.0.11756677@1796565973.685042452 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796565973.685042452
  TX    shark_dump: 0.0.11756679@1796565979.968323729 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796565979.968323729
  TX    hcs_message: 0.0.11756679@1796565985.159632196 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796565985.159632196
  TX    buy: 0.0.11756677@1796566001.048313618 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566001.048313618
  TX    shark_dump: 0.0.11756679@1796566002.891366204 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566002.891366204
  TX    hcs_message: 0.0.11756679@1796566006.698559078 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566006.698559078
  TX    buy: 0.0.11756677@1796566002.382349164 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566002.382349164
  TX    buy: 0.0.11756677@1796566015.805151359 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566015.805151359
  TX    shark_dump: 0.0.11756679@1796566021.971743958 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566021.971743958
  TX    hcs_message: 0.0.11756679@1796566021.791432350 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566021.791432350
  TX    buy: 0.0.11756677@1796566032.793373232 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566032.793373232
  TX    hcs_message: 0.0.11756677@1796566039.954170039 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566039.954170039
  TX    shark_dump: 0.0.11756679@1796566040.622013904 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566040.622013904
  TX    hcs_message: 0.0.11756679@1796566044.757842368 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566044.757842368
  TX    sell: 0.0.11756677@1796566048.053551136 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566048.053551136
  TX    hcs_message: 0.0.11756677@1796566051.743615286 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566051.743615286
  TX    hcs_message: 0.0.11756677@1796566062.666496801 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566062.666496801
  TX    hcs_message: 0.0.11756679@1796566062.850823565 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566062.850823565
  TX    hcs_message: 0.0.11756679@1796566066.469994208 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566066.469994208
  TX    hcs_message: 0.0.11756679@1796566084.698423834 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566084.698423834
  TX    hcs_message: 0.0.11756679@1796566102.479453442 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566102.479453442
  TX    shark_buy: 0.0.11756679@1796566122.063013341 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566122.063013341
  TX    hcs_message: 0.0.11756679@1796566122.643011050 [success]
        https://hashscan.io/testnet/transaction/0.0.11756679@1796566122.643011050
  TX    hcs_message: 0.0.11756677@1796566134.788203196 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566134.788203196
  TX    payout: 0.0.11756678@1796566138.699127300 [success]
        https://hashscan.io/testnet/transaction/0.0.11756678@1796566138.699127300
  TX    hcs_message: 0.0.11756677@1796566142.484354509 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566142.484354509
  TX    hcs_message: 0.0.11756677@1796566142.954950817 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566142.954950817
  TX    fee_waive: 0.0.11756677@1796566147.238735613 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566147.238735613
  TX    sell: 0.0.11756677@1796566149.673580982 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566149.673580982
  TX    fee_restore: 0.0.11756677@1796566268.913716693 [success]
        https://hashscan.io/testnet/transaction/0.0.11756677@1796566268.913716693
--- E2E transaction IDs (43):
  0.0.11756281@1796565943.585746722  success  account_create
  0.0.11756281@1796565945.457768130  success  account_create
  0.0.11756281@1796565948.099199578  success  account_create
  0.0.11756281@1796565947.498406373  success  account_create
  0.0.11756281@1796565948.248820759  success  account_create
  0.0.11756677@1796565954.259123654  success  buy
  0.0.11756677@1796565953.822087179  success  hcs_message
  0.0.11756677@1796565958.068630183  success  lock
  0.0.11756677@1796565961.796770486  failed  unlock_schedule
  0.0.11756677@1796565959.303973909  success  hcs_message
  0.0.11756679@1796565960.751140322  success  hcs_message
  0.0.11756677@1796565970.751179633  success  unlock
  0.0.11756677@1796565968.133268636  success  hcs_message
  0.0.11756677@1796565973.685042452  success  buy
  0.0.11756679@1796565979.968323729  success  shark_dump
  0.0.11756679@1796565985.159632196  success  hcs_message
  0.0.11756677@1796566001.048313618  success  buy
  0.0.11756679@1796566002.891366204  success  shark_dump
  0.0.11756679@1796566006.698559078  success  hcs_message
  0.0.11756677@1796566002.382349164  success  buy
  0.0.11756677@1796566015.805151359  success  buy
  0.0.11756679@1796566021.971743958  success  shark_dump
  0.0.11756679@1796566021.791432350  success  hcs_message
  0.0.11756677@1796566032.793373232  success  buy
  0.0.11756677@1796566039.954170039  success  hcs_message
  0.0.11756679@1796566040.622013904  success  shark_dump
  0.0.11756679@1796566044.757842368  success  hcs_message
  0.0.11756677@1796566048.053551136  success  sell
  0.0.11756677@1796566051.743615286  success  hcs_message
  0.0.11756677@1796566062.666496801  success  hcs_message
  0.0.11756679@1796566062.850823565  success  hcs_message
  0.0.11756679@1796566066.469994208  success  hcs_message
  0.0.11756679@1796566084.698423834  success  hcs_message
  0.0.11756679@1796566102.479453442  success  hcs_message
  0.0.11756679@1796566122.063013341  success  shark_buy
  0.0.11756679@1796566122.643011050  success  hcs_message
  0.0.11756677@1796566134.788203196  success  hcs_message
  0.0.11756678@1796566138.699127300  success  payout
  0.0.11756677@1796566142.484354509  success  hcs_message
  0.0.11756677@1796566142.954950817  success  hcs_message
  0.0.11756677@1796566147.238735613  success  fee_waive
  0.0.11756677@1796566149.673580982  success  sell
  0.0.11756677@1796566268.913716693  success  fee_restore
=== E2E RESULT: FAIL (stopped: HTTP request failed.

Status: 401
URL: <SEPOLIA_RPC_URL masked>/
Request body: {"method":"eth_call","params":[{"data":"0xa1472844000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000a00000000000000000000000000000000000000000000000000000000000000160000000000000000000000000000000000000000000000000000000000000001d0c6532652d6d7862777a666a6d0a736861726b626c7566660365746800000000000000000000000000000000000000000000000000000000000000000000008459d1d43cfff699f929d9c74f05e0b0098824e02612c87587c4a98ceda896c585a1be23c10000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000001c636f6d2e736861726b626c7566662e726f756e64735f706c617965640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000014782d62617463682d676174657761793a74727565000000000000000000000000","to":"0xeeeeeeee14d718c2b47d9923deab1335e144eeee"},"latest"]}
 
Raw Call Arguments:
  to:    0xeeeeeeee14d718c2b47d9923deab1335e144eeee
  data:  0xa1472844000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000a00000000000000000000000000000000000000000000000000000000000000160000000000000000000000000000000000000000000000000000000000000001d0c6532652d6d7862777a666a6d0a736861726b626c7566660365746800000000000000000000000000000000000000000000000000000000000000000000008459d1d43cfff699f929d9c74f05e0b0098824e02612c87587c4a98ceda896c585a1be23c10000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000001c636f6d2e736861726b626c7566662e726f756e64735f706c617965640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000014782d62617463682d676174657761793a74727565000000000000000000000000
 
Contract Call:
  address:   0xeeeeeeee14d718c2b47d9923deab1335e144eeee
  function:  resolveWithGateways(bytes name, bytes data, string[] gateways)
  args:                         (0x0c6532652d6d7862777a666a6d0a736861726b626c7566660365746800, 0x59d1d43cfff699f929d9c74f05e0b0098824e02612c87587c4a98ceda896c585a1be23c10000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000001c636f6d2e736861726b626c7566662e726f756e64735f706c6179656400000000, ["x-batch-gateway:true"])

Docs: https://viem.sh/docs/contract/readContract
Details: "UNAUTHORIZED"
Version: viem@2.58.8)
 ELIFECYCLE  Command failed with exit code 1.
```
