import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  canonicalJson,
  drawSnapshotTimes,
  sha256Hex,
  snapshotCommit,
  verifySnapshotReveal,
  type SnapshotReveal,
} from '../src/snapshots.ts';

const SALT = 'ab'.repeat(32);

test('sha256Hex matches the standard test vectors and node:crypto', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  const text = '{"roundId":"7","salt":"ü"}';
  assert.equal(sha256Hex(text), createHash('sha256').update(text, 'utf8').digest('hex'));
});

test('canonical JSON sorts keys, drops undefined and refuses non-JSON values', () => {
  assert.equal(canonicalJson({ b: 1, a: [true, null, 'x'], c: { z: 1, y: 2 } }), '{"a":[true,null,"x"],"b":1,"c":{"y":2,"z":1}}');
  assert.equal(canonicalJson({ a: undefined, b: 'q"' }), '{"b":"q\\""}');
  assert.throws(() => canonicalJson({ n: 1n }), TypeError);
  assert.throws(() => canonicalJson({ n: Number.NaN }), TypeError);
});

test('snapshot commit/reveal round-trips and detects tampering', () => {
  const reveal: SnapshotReveal = { roundId: '7', times: [1_030_000, 1_250_000, 1_569_999], salt: SALT };
  const commit = snapshotCommit(reveal);
  assert.match(commit, /^[0-9a-f]{64}$/);
  assert.equal(commit, createHash('sha256').update(canonicalJson(reveal)).digest('hex'));
  assert.equal(verifySnapshotReveal(commit, reveal), true);
  // Key order in the revealed JSON does not matter.
  assert.equal(verifySnapshotReveal(commit, { salt: SALT, times: reveal.times, roundId: '7' }), true);
  assert.equal(verifySnapshotReveal(commit, { ...reveal, times: [1_030_000, 1_250_001, 1_569_999] }), false);
  assert.equal(verifySnapshotReveal(commit, { ...reveal, salt: 'cd'.repeat(32) }), false);
  assert.equal(verifySnapshotReveal(commit, { ...reveal, roundId: '8' }), false);
  assert.throws(() => snapshotCommit({ ...reveal, salt: 'short' }), RangeError);
});

test('snapshot times are drawn within [0.05, 0.95] × ROUND_SECONDS and sorted', () => {
  const start = 1_000_000;
  const low = drawSnapshotTimes({ count: 3, roundStartMs: start, roundSeconds: 600, randomInt: () => 0 });
  assert.deepEqual(low, [start + 30_000, start + 30_000, start + 30_000]);
  const high = drawSnapshotTimes({ count: 2, roundStartMs: start, roundSeconds: 600, randomInt: (n) => n - 1 });
  assert.deepEqual(high, [start + 570_000, start + 570_000]);
  const picks = [500, 5, 99_000];
  const mixed = drawSnapshotTimes({ count: 3, roundStartMs: start, roundSeconds: 600, randomInt: () => picks.shift()! });
  assert.deepEqual(mixed, [start + 30_005, start + 30_500, start + 129_000]);
});
