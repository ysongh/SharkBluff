import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOutflow, forfeit, sellWarning } from '../src/forfeit.ts';
import type { StreakState } from '../src/points.ts';

test("FORFEIT_MODE 'all' zeroes unpaid points on any outflow", () => {
  assert.deepEqual(forfeit(5_000n, 1n, 100n, 'all'), { keptMp: 0n, lostMp: 5_000n });
  assert.deepEqual(forfeit(5_000n, 100n, 100n, 'all'), { keptMp: 0n, lostMp: 5_000n });
});

test("FORFEIT_MODE 'proportional' keeps unpaid × (1 − sent / balance_before), rounded down", () => {
  assert.deepEqual(forfeit(5_000n, 25n, 100n, 'proportional'), { keptMp: 3_750n, lostMp: 1_250n });
  assert.deepEqual(forfeit(1_000n, 1n, 3n, 'proportional'), { keptMp: 666n, lostMp: 334n });
  assert.deepEqual(forfeit(1_000n, 3n, 3n, 'proportional'), { keptMp: 0n, lostMp: 1_000n });
});

test('sending nothing forfeits nothing', () => {
  assert.deepEqual(forfeit(5_000n, 0n, 100n, 'all'), { keptMp: 5_000n, lostMp: 0n });
});

test('an outflow resets the streak to now, or clears it when the balance empties', () => {
  const state: StreakState = { streakStartMs: 1_000, unpaidMp: 9_000n, lastSettledMs: 50_000, bestStreakMs: 49_000 };
  const partial = applyOutflow(state, { sentUnits: 10n, balanceBeforeUnits: 100n, mode: 'all', nowMs: 50_000 });
  assert.equal(partial.state.streakStartMs, 50_000);
  assert.equal(partial.state.unpaidMp, 0n);
  assert.equal(partial.lostMp, 9_000n);
  assert.equal(partial.state.bestStreakMs, 49_000);

  const all = applyOutflow(state, { sentUnits: 100n, balanceBeforeUnits: 100n, mode: 'proportional', nowMs: 50_000 });
  assert.equal(all.state.streakStartMs, null);
  assert.equal(all.state.unpaidMp, 0n);
});

test('the sell modal text matches PRP §4.4 exactly', () => {
  assert.equal(sellWarning(123_456n, 250n), 'Sell now and lose 123.456 pts and pay 2.5 DIAM tax to the pot.');
  assert.equal(sellWarning(0n, 0n), 'Sell now and lose 0 pts and pay 0 DIAM tax to the pot.');
});
