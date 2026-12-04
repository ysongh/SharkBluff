import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MULTIPLIER_CAP,
  accrue,
  applyInflow,
  bonusMillipoints,
  formatPoints,
  nextTierAtMs,
  pointsPerSecond,
  settle,
  streakMultiplier,
  totalMultiplier,
  type StreakState,
} from '../src/points.ts';

const ROUND = 600; // seconds: tiers start 60 s, 180 s and 360 s into a streak

test('streak multiplier tiers at 10% / 30% / 60% of ROUND_SECONDS', () => {
  const cases: Array<[number, number]> = [
    [0, 100],
    [59_999, 100],
    [60_000, 150],
    [179_999, 150],
    [180_000, 200],
    [359_999, 200],
    [360_000, 300],
    [10_000_000, 300],
  ];
  for (const [elapsed, expected] of cases) assert.equal(streakMultiplier(0, elapsed, ROUND), expected, `at ${elapsed} ms`);
});

test('accrual across tier boundaries integrates each tier separately', () => {
  // 100 DIAM held 400 s from the streak start: 100 × (1.0·60 + 1.5·120 + 2.0·180 + 3.0·40) = 72,000 pts.
  const mp = accrue({ units: 10_000n, streakStartMs: 0, fromMs: 0, toMs: 400_000, roundSeconds: ROUND });
  assert.equal(mp, 72_000_000n);
  assert.equal(formatPoints(mp), '72000');

  // Splitting the interval anywhere loses at most 1 mp per piece to rounding.
  const split = 123_457;
  const a = accrue({ units: 10_000n, streakStartMs: 0, fromMs: 0, toMs: split, roundSeconds: ROUND });
  const b = accrue({ units: 10_000n, streakStartMs: 0, fromMs: split, toMs: 400_000, roundSeconds: ROUND });
  assert.ok(mp - (a + b) >= 0n && mp - (a + b) <= 1n);

  // A streak that started before the interval keeps its tier.
  const late = accrue({ units: 100n, streakStartMs: 0, fromMs: 200_000, toMs: 210_000, roundSeconds: ROUND });
  assert.equal(late, 20_000n); // 1 DIAM × 2.0 × 10 s = 20 pts
});

test('lock multiplier stacks with the streak and the total is capped at 6.0', () => {
  assert.equal(totalMultiplier(200, null), 200);
  assert.equal(totalMultiplier(150, 150), 225);
  assert.equal(totalMultiplier(300, 150), 450);
  assert.equal(totalMultiplier(200, 300), 600);
  assert.equal(totalMultiplier(300, 300), MULTIPLIER_CAP); // 9.0 capped to 6.0
  assert.equal(totalMultiplier(300, 200), MULTIPLIER_CAP);

  // 1 DIAM at streak 3.0 with an L lock (3.0): 6.0 × 40 s = 240 pts, not 360.
  const capped = accrue({
    units: 100n,
    streakStartMs: 0,
    fromMs: 360_000,
    toMs: 400_000,
    roundSeconds: ROUND,
    lock: { untilMs: 500_000, multiplier: 300 },
  });
  assert.equal(capped, 240_000n);

  // The lock ends mid-interval: 1 DIAM × (1.5·2.0·20 s + 1.5·30 s) = 105 pts.
  const ending = accrue({
    units: 100n,
    streakStartMs: 0,
    fromMs: 100_000,
    toMs: 150_000,
    roundSeconds: ROUND,
    lock: { untilMs: 120_000, multiplier: 200 },
  });
  assert.equal(ending, 105_000n);
});

test('settle clamps accrual to the round window and tracks the best streak', () => {
  const start: StreakState = { streakStartMs: 1_000_000, unpaidMp: 5n, lastSettledMs: 900_000, bestStreakMs: 0 };
  const ctx = { units: 100n, lock: null, roundSeconds: ROUND, roundStartMs: 1_000_000, roundEndMs: 1_600_000 };
  const after = settle(start, ctx, 1_700_000);
  // A whole round for 1 DIAM: 60·1 + 120·1.5 + 180·2 + 240·3 = 1,320 pts.
  assert.equal(after.unpaidMp, 5n + 1_320_000n);
  assert.equal(after.lastSettledMs, 1_700_000);
  assert.equal(after.bestStreakMs, 600_000);
  // Settling again adds nothing (accrual stops at round end).
  assert.equal(settle(after, ctx, 1_800_000).unpaidMp, after.unpaidMp);
  // Nothing accrues without a balance.
  assert.equal(settle(start, { ...ctx, units: 0n }, 1_700_000).unpaidMp, 5n);
});

test('inflow starts a streak from zero but never resets a running one', () => {
  const empty: StreakState = { streakStartMs: null, unpaidMp: 0n, lastSettledMs: 0, bestStreakMs: 0 };
  assert.equal(applyInflow(empty, 0n, 42).streakStartMs, 42);
  const running: StreakState = { ...empty, streakStartMs: 7 };
  assert.equal(applyInflow(running, 500n, 42).streakStartMs, 7);
});

test('next tier time, points rate and flat bonuses', () => {
  assert.equal(nextTierAtMs(0, 0, ROUND), 60_000);
  assert.equal(nextTierAtMs(0, 60_000, ROUND), 180_000);
  assert.equal(nextTierAtMs(0, 400_000, ROUND), null);
  assert.equal(pointsPerSecond(10_000n, 150), '150'); // 100 DIAM × 1.5
  assert.equal(pointsPerSecond(1n, 225), '0.0225'); // 0.01 DIAM × 2.25
  assert.equal(bonusMillipoints(10_000n, 30_000), 3_000_000n); // 100 DIAM × 30 s = 3,000 pts
});
