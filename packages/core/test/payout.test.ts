import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batches, splitPot } from '../src/payout.ts';

const total = (allocs: Array<{ units: bigint }>) => allocs.reduce((sum, a) => sum + a.units, 0n);

test('pro-rata payout in integer units, remainder to the top scorer', () => {
  const even = splitPot(1_000n, [
    { playerId: 'a', points: 1n },
    { playerId: 'b', points: 1n },
    { playerId: 'c', points: 1n },
  ]);
  assert.deepEqual(even, [
    { playerId: 'a', units: 334n },
    { playerId: 'b', units: 333n },
    { playerId: 'c', units: 333n },
  ]);
  assert.equal(total(even), 1_000n);

  const topLater = splitPot(100n, [
    { playerId: 'a', points: 1n },
    { playerId: 'b', points: 2n },
  ]);
  assert.deepEqual(topLater, [
    { playerId: 'a', units: 33n },
    { playerId: 'b', units: 67n },
  ]);

  const exact = splitPot(10_000n, [
    { playerId: 'a', points: 5_000n },
    { playerId: 'b', points: 3_000n },
    { playerId: 'c', points: 2_000n },
  ]);
  assert.deepEqual(exact.map((a) => a.units), [5_000n, 3_000n, 2_000n]);
});

test('zero-point players get nothing; an empty pot or no points pays nothing', () => {
  const allocs = splitPot(7n, [
    { playerId: 'a', points: 0n },
    { playerId: 'b', points: 10n },
  ]);
  assert.deepEqual(allocs, [{ playerId: 'b', units: 7n }]);
  assert.deepEqual(splitPot(0n, [{ playerId: 'a', points: 5n }]), []);
  assert.deepEqual(splitPot(100n, [{ playerId: 'a', points: 0n }]), []);
});

test('payout batches respect the transfer-list size', () => {
  const ids = Array.from({ length: 10 }, (_, n) => n);
  assert.deepEqual(batches(ids, 9), [[0, 1, 2, 3, 4, 5, 6, 7, 8], [9]]);
  assert.deepEqual(batches([], 9), []);
  assert.throws(() => batches(ids, 0), RangeError);
});
