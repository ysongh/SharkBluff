// Pins the Verify page's independent checks (src/lib/verify.ts) to the real
// core implementation the server commits with. Runs under tsx with the real
// modules; nothing here touches a network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  canonicalJson as coreCanonicalJson,
  commitHash,
  payoutHash,
  payoutLinesMatchSplit,
  planCommit,
  snapshotCommit,
  type PayoutLine as CorePayoutLine,
  type SharkPlan,
} from '@shark-bluff/core';
import { canonicalJson, commitOf, linesMatchSplit, payoutHashOf, sha256Hex, type PayoutLine } from '../src/lib/verify.ts';

const salt = () => randomBytes(32).toString('hex');

test('canonical JSON matches core on nested, unordered and unicode input', () => {
  const samples: unknown[] = [
    { b: 1, a: [3, { z: 'é', y: null, x: true }], c: 'quote " and \\ backslash' },
    { roundId: '12', times: [1_800_000_030_000, 1_800_000_200_123], salt: salt() },
    [{ k: undefined, j: 0 }, 'Shark shakeout — it plans to buy back within ~45s'],
    { 'Z': 1, 'a': 2, '_': 3, 'é': 4 },
  ];
  for (const sample of samples) assert.equal(canonicalJson(sample), coreCanonicalJson(sample));
  assert.throws(() => canonicalJson({ n: Number.NaN }), TypeError);
});

test('WebCrypto sha256 and commits match core', async () => {
  assert.equal(await sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  const reveal = { roundId: '3', times: [1_800_000_031_000, 1_800_000_400_000], salt: salt() };
  assert.equal(await commitOf(reveal), snapshotCommit(reveal));
  const plan: SharkPlan = {
    planId: '9',
    roundId: '3',
    intent: 'shakeout',
    horizonSeconds: 90,
    note: 'shake out the weak hands, then buy back cheaper',
    createdMs: 1_800_000_050_000,
    salt: salt(),
  };
  assert.equal(await commitOf(plan), planCommit(plan));
  assert.equal(await commitOf({ x: [1, 'two'] }), commitHash({ x: [1, 'two'] }));
});

test('payout hash and the pro-rata check match core', async () => {
  const lines: PayoutLine[] = [
    ['3', '0.0.1003', '2000', '1347'],
    ['5', '0.0.1005', '1000', '673'],
    ['9', '0.0.1009', '1', '0'],
  ];
  assert.equal(await payoutHashOf('7', '2020', lines), payoutHash({ roundId: '7', potUnits: 2_020n, lines: lines as CorePayoutLine[] }));
  assert.equal(linesMatchSplit(2_020n, lines), payoutLinesMatchSplit(2_020n, lines as CorePayoutLine[]));
  for (const pot of [0n, 1n, 7n, 2_020n, 1_000_003n]) {
    const total = 3_001n;
    const shares = [2_000n, 1_000n, 1n].map((p) => (pot * p) / total);
    shares[0]! += pot - shares.reduce((a, b) => a + b, 0n);
    const exact = lines.map((l, n): PayoutLine => [l[0], l[1], l[2], String(pot === 0n ? 0n : shares[n])]);
    assert.equal(linesMatchSplit(pot, exact), true, `pot ${pot}`);
    assert.equal(payoutLinesMatchSplit(pot, exact as CorePayoutLine[]), true, `core agrees for pot ${pot}`);
  }
  const unfair: PayoutLine[] = [
    ['3', '0.0.1003', '1000', '333'],
    ['5', '0.0.1005', '1000', '334'],
  ];
  assert.equal(linesMatchSplit(667n, unfair), false, 'the remainder belongs to the first top scorer');
  assert.equal(payoutLinesMatchSplit(667n, unfair as CorePayoutLine[]), false);
});
