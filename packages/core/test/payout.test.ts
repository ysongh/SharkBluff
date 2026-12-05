import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batches, payoutHash, payoutLinesMatchSplit, splitPot, type PayoutLine } from '../src/payout.ts';
import { commitHash, sha256Hex } from '../src/snapshots.ts';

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

test('the payout hash commits to the round, the pot and every line, in order', () => {
  const lines: PayoutLine[] = [
    ['3', '0.0.1003', '1000', '334'],
    ['5', '0.0.1005', '1000', '333'],
    ['9', '0.0.1009', '1000', '333'],
  ];
  const hash = payoutHash({ roundId: '7', potUnits: 1_000n, lines });
  assert.match(hash, /^[0-9a-f]{64}$/);
  // Recomputable from the canonical JSON the Verify page builds: keys sorted, no whitespace.
  assert.equal(
    hash,
    commitHash({ lines, potUnits: '1000', roundId: '7' }),
  );
  assert.equal(sha256Hex(`{"lines":${JSON.stringify(lines)},"potUnits":"1000","roundId":"7"}`), hash);
  assert.notEqual(payoutHash({ roundId: '8', potUnits: 1_000n, lines }), hash);
  assert.notEqual(payoutHash({ roundId: '7', potUnits: 999n, lines }), hash);
  const changed = lines.map((l) => [...l]) as PayoutLine[];
  changed[1]![3] = '334';
  assert.notEqual(payoutHash({ roundId: '7', potUnits: 1_000n, lines: changed }), hash);
  assert.notEqual(payoutHash({ roundId: '7', potUnits: 1_000n, lines: [lines[1]!, lines[0]!, lines[2]!] }), hash);
});

test('posted payout lines can be checked against the pro-rata split', () => {
  const lines: PayoutLine[] = [
    ['3', '0.0.1003', '1000', '334'],
    ['5', '0.0.1005', '1000', '333'],
    ['9', '0.0.1009', '1000', '333'],
  ];
  assert.equal(payoutLinesMatchSplit(1_000n, lines), true);
  const skewed = lines.map((l) => [...l]) as PayoutLine[];
  skewed[0]![3] = '333';
  skewed[2]![3] = '334';
  assert.equal(payoutLinesMatchSplit(1_000n, skewed), false, 'the remainder belongs to the first top scorer');
  assert.equal(payoutLinesMatchSplit(1_001n, lines), false);
  assert.equal(payoutLinesMatchSplit(0n, [['3', '0.0.1003', '1000', '0']]), true, 'an empty pot pays nothing');
});
