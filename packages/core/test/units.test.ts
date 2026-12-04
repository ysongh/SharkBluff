import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  diamToUnits,
  formatUnits,
  hbarToTinybars,
  parseUnits,
  tinybarsToHbar,
  unitsToDiam,
} from '../src/units.ts';

test('hbarToTinybars parses decimal HBAR exactly', () => {
  assert.equal(hbarToTinybars('20'), 2_000_000_000n);
  assert.equal(hbarToTinybars('1.5'), 150_000_000n);
  assert.equal(hbarToTinybars('0.00000001'), 1n);
  assert.equal(hbarToTinybars(' 200 '), 20_000_000_000n);
});

test('diamToUnits parses the PRP supply (10,000,000.00 DIAM) exactly', () => {
  assert.equal(diamToUnits('10000000.00'), 1_000_000_000n);
  assert.equal(diamToUnits('0.01'), 1n);
  assert.equal(diamToUnits('20000'), 2_000_000n);
});

test('parseUnits stays exact beyond 2^53 (int64 max)', () => {
  assert.equal(hbarToTinybars('92233720368.54775807'), 9_223_372_036_854_775_807n);
  assert.equal(parseUnits('9007199254740993', 0), 9_007_199_254_740_993n);
});

test('parseUnits rejects malformed, negative and over-precise input', () => {
  for (const bad of ['', '-1', '1e3', '1.', '.5', 'abc', '1,000', '0x10', 'NaN']) {
    assert.throws(() => hbarToTinybars(bad), SyntaxError, `should reject '${bad}'`);
  }
  assert.throws(() => diamToUnits('1.234'), RangeError);
  assert.throws(() => hbarToTinybars('0.000000001'), RangeError);
  assert.throws(() => parseUnits('1', -1), RangeError);
  assert.throws(() => parseUnits('1', 1.5), RangeError);
});

test('formatUnits renders integers without floats or trailing zeros', () => {
  assert.equal(tinybarsToHbar(150_000_000n), '1.5');
  assert.equal(tinybarsToHbar(2_000_000_000n), '20');
  assert.equal(tinybarsToHbar(1n), '0.00000001');
  assert.equal(unitsToDiam(1n), '0.01');
  assert.equal(unitsToDiam(0n), '0');
  assert.equal(formatUnits(-50n, 2), '-0.5');
  assert.equal(formatUnits(7n, 0), '7');
  assert.equal(tinybarsToHbar(9_223_372_036_854_775_807n), '92233720368.54775807');
});

test('parse and format round-trip', () => {
  for (const s of ['0', '1', '0.5', '123.45', '10000000']) {
    assert.equal(unitsToDiam(diamToUnits(s)), s);
  }
});
