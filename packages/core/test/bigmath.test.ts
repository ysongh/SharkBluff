import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ceilDiv, floorDiv, isqrt, parseDecimalRatio, ratio } from '../src/bigmath.ts';

test('floor and ceil division round in the stated direction', () => {
  assert.equal(floorDiv(7n, 2n), 3n);
  assert.equal(ceilDiv(7n, 2n), 4n);
  assert.equal(floorDiv(-7n, 2n), -4n);
  assert.equal(ceilDiv(-7n, 2n), -3n);
  assert.equal(ceilDiv(6n, 2n), 3n);
  assert.throws(() => floorDiv(1n, 0n), RangeError);
});

test('isqrt is the exact integer square root, even past 2^53', () => {
  for (const n of [0n, 1n, 2n, 3n, 4n, 8n, 9n, 10n, 99n, 100n, 101n]) {
    const r = isqrt(n);
    assert.ok(r * r <= n && (r + 1n) * (r + 1n) > n, `isqrt(${n}) = ${r}`);
  }
  const big = (2n ** 64n + 12_345n) ** 2n + 7n;
  assert.equal(isqrt(big), 2n ** 64n + 12_345n);
  assert.throws(() => isqrt(-1n), RangeError);
});

test('decimal strings parse to exact reduced ratios', () => {
  assert.deepEqual(parseDecimalRatio('0.0000002'), { num: 1n, den: 5_000_000n });
  assert.deepEqual(parseDecimalRatio('20'), { num: 20n, den: 1n });
  assert.deepEqual(ratio(6n, -4n), { num: -3n, den: 2n });
  assert.throws(() => parseDecimalRatio('1e-7'), SyntaxError);
});
