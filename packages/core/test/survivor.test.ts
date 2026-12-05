import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCrash, isSurvivor, survivorBonus, type CrashTracker } from '../src/survivor.ts';

const PARAMS = { dropPct: 8, lookbackSeconds: 60, cooldownSeconds: 90, windowSeconds: 60 };
const IDLE: CrashTracker = { open: null, lastEndMs: null };

test('a crash starts at an 8% drop from the trailing 60 s max', () => {
  const history = [
    { atMs: 10_000, price: 1_000_000n },
    { atMs: 30_000, price: 980_000n },
  ];
  const crash = checkCrash(history, { atMs: 50_000, price: 920_000n }, PARAMS, IDLE);
  assert.equal(crash.start, true);
  if (crash.start) {
    assert.equal(crash.peak, 1_000_000n);
    assert.equal(crash.endsAtMs, 110_000);
    assert.equal(crash.dropBasisPoints, 800n);
  }
  assert.equal(checkCrash(history, { atMs: 50_000, price: 920_001n }, PARAMS, IDLE).start, false);
});

test('prices older than the lookback window do not count', () => {
  // A peak that was replaced before the window opened is ignored.
  const history = [
    { atMs: 0, price: 1_000_000n },
    { atMs: 500, price: 950_000n },
  ];
  assert.equal(checkCrash(history, { atMs: 61_000, price: 900_000n }, PARAMS, IDLE).start, false);
  assert.equal(checkCrash(history, { atMs: 60_000, price: 900_000n }, PARAMS, IDLE).start, true);
});

test('the price in effect when the window opens counts (prices are a step function)', () => {
  // No trade for 61 s: the price was still 1,000,000 when the 60 s window opened.
  const history = [{ atMs: 0, price: 1_000_000n }];
  const crash = checkCrash(history, { atMs: 61_000, price: 900_000n }, PARAMS, IDLE);
  assert.equal(crash.start, true);
  if (crash.start) assert.equal(crash.peak, 1_000_000n);
  // Points after `now` are ignored.
  assert.equal(checkCrash([{ atMs: 70_000, price: 5_000_000n }], { atMs: 61_000, price: 900_000n }, PARAMS, IDLE).start, false);
});

test('one crash at a time, then a cooldown after it closes', () => {
  const history = [{ atMs: 100_000, price: 1_000_000n }];
  const drop = (atMs: number) => ({ atMs, price: 500_000n });
  assert.equal(checkCrash(history, drop(120_000), PARAMS, { open: { startMs: 90_000, endsAtMs: 150_000 }, lastEndMs: null }).start, false);
  const cooling: CrashTracker = { open: null, lastEndMs: 100_000 };
  assert.equal(checkCrash(history, drop(150_000), PARAMS, cooling).start, false);
  assert.equal(checkCrash([{ atMs: 180_000, price: 1_000_000n }], drop(190_000), PARAMS, cooling).start, true);
});

test('survivors held MIN_HOLD at crash start and had no outflow in the window', () => {
  assert.equal(isSurvivor({ heldAtStartUnits: 1_000n, minHoldUnits: 1_000n, outflowInWindow: false }), true);
  assert.equal(isSurvivor({ heldAtStartUnits: 999n, minHoldUnits: 1_000n, outflowInWindow: false }), false);
  assert.equal(isSurvivor({ heldAtStartUnits: 5_000n, minHoldUnits: 1_000n, outflowInWindow: true }), false);
  // 50 DIAM × 30 s = 1,500 pts
  assert.equal(survivorBonus(5_000n, 30_000), 1_500_000n);
});
