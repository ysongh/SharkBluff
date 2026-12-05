import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOYAL_STREAK_MULTIPLIER,
  clampBuyTinybars,
  clampDumpUnits,
  isLoyal,
  planCommit,
  sharkBaseline,
  sharkPnl,
  tipText,
  topUp,
  valueTinybars,
  verifyPlanReveal,
  type SharkPlan,
} from '../src/shark.ts';

test('Shark trades are capped at 10% of its tokens (dump) or HBAR (buy) per tick', () => {
  assert.equal(clampDumpUnits(500_000n, 2_000_000n), 200_000n);
  assert.equal(clampDumpUnits(100_000n, 2_000_000n), 100_000n);
  assert.equal(clampDumpUnits(-5n, 2_000_000n), 0n);
  assert.equal(clampDumpUnits(10n, 9n), 0n);
  assert.equal(clampBuyTinybars(50_000_000_000n, 20_000_000_000n), 2_000_000_000n);
  assert.equal(clampBuyTinybars(1n, 20_000_000_000n), 1n);
});

test('PnL against the round-start baseline, valued at the spot price', () => {
  // 200 HBAR + 20,000 DIAM at 0.014 HBAR = 480 HBAR baseline.
  const baseline = sharkBaseline({ tinybars: 20_000_000_000n, units: 2_000_000n, price: 1_400_000n });
  assert.equal(baseline, 48_000_000_000n);
  assert.equal(valueTinybars(1n, 1_400_000n), 14_000n);
  // Dumped 2,000 DIAM for 30 HBAR; the price fell to 0.0136.
  const pnl = sharkPnl({ tinybars: 23_000_000_000n, units: 1_800_000n, price: 1_360_000n, baseline });
  assert.equal(pnl, 23_000_000_000n + 24_480_000_000n - 48_000_000_000n);
  assert.ok(pnl < 0n);
  assert.equal(sharkPnl({ tinybars: 1n, units: 0n, price: 0n, baseline: 0n }), 1n);
});

test('round-start funding only tops up to the target', () => {
  assert.equal(topUp(20_000_000_000n, 0n), 20_000_000_000n);
  assert.equal(topUp(20_000_000_000n, 15_000_000_000n), 5_000_000_000n);
  assert.equal(topUp(20_000_000_000n, 25_000_000_000n), 0n);
});

test('plan commit/reveal: the revealed plan must hash to the commit', () => {
  const plan: SharkPlan = {
    planId: '3',
    roundId: '7',
    intent: 'shakeout',
    horizonSeconds: 90,
    note: 'shake out the weak hands, buy back cheaper',
    createdMs: 1_800_000_000_000,
    salt: '5a'.repeat(32),
  };
  const commit = planCommit(plan);
  assert.match(commit, /^[0-9a-f]{64}$/);
  assert.equal(verifyPlanReveal(commit, plan), true);
  assert.equal(verifyPlanReveal(commit, { ...plan, intent: 'real_exit' }), false);
  assert.equal(verifyPlanReveal(commit, { ...plan, horizonSeconds: 91 }), false);
  assert.throws(() => planCommit({ ...plan, salt: 'nope' }), RangeError);
});

test('loyal-holder tips: streak multiplier >= 2.0, with the exact PRP §4.8 text', () => {
  assert.equal(LOYAL_STREAK_MULTIPLIER, 200);
  assert.equal(isLoyal(150), false);
  assert.equal(isLoyal(200), true);
  assert.equal(isLoyal(300), true);
  assert.equal(tipText('shakeout', 44.6), 'Shark shakeout — it plans to buy back within ~45s');
  assert.equal(tipText('shakeout', -3), 'Shark shakeout — it plans to buy back within ~0s');
  assert.equal(tipText('real_exit', 60), 'Shark real exit');
});
