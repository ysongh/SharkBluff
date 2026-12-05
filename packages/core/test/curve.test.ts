import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_TAX,
  buyCost,
  curveArea,
  curveParamsFromHbar,
  exitTax,
  maxUnitsForBudget,
  quoteBuy,
  quoteSell,
  sellRefund,
  spotPriceTinybars,
} from '../src/curve.ts';

// PRP §13 defaults: P0 = 0.01 HBAR, K = 2e-7 HBAR.
const C = curveParamsFromHbar('0.01', '0.0000002');
const P0 = 1_000_000; // tinybars per DIAM
const K = 20; // tinybars per DIAM per DIAM
const TAX = { num: 1n, den: 5n };

const price = (sTokens: number) => P0 + K * sTokens;
const areaFloat = (fromUnits: bigint, toUnits: bigint) => {
  const a = curveArea(C, fromUnits, toUnits);
  return Number(a.num) / Number(a.den);
};

/** Composite Simpson's rule over [a, b] (whole DIAM). */
function simpson(f: (x: number) => number, a: number, b: number, n = 1000): number {
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i += 1) sum += f(a + i * h) * (i % 2 === 0 ? 2 : 4);
  return (sum * h) / 3;
}

function riemann(f: (x: number) => number, a: number, b: number, n: number, side: 'left' | 'right'): number {
  const h = (b - a) / n;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += f(a + (side === 'left' ? i : i + 1) * h);
  return sum * h;
}

const CASES: Array<[bigint, bigint]> = [
  [0n, 10_000n],
  [123_456n, 789n],
  [5_000_000n, 250_000n],
  [900_000_000n, 100_001n],
];

test('env values parse to exact tinybar ratios', () => {
  assert.deepEqual(C.p0, { num: 1_000_000n, den: 1n });
  assert.deepEqual(C.k, { num: 20n, den: 1n });
  assert.deepEqual(curveParamsFromHbar('0.01', '0.000000001').k, { num: 1n, den: 10n });
  assert.throws(() => curveParamsFromHbar('0', '0.0000002'), RangeError);
});

test('buy and sell closed forms match numeric integration of p(s) = P0 + K·s', () => {
  for (const [s, d] of CASES) {
    const a = Number(s) / 100;
    const b = Number(s + d) / 100;
    const exact = areaFloat(s, s + d);
    const numeric = simpson(price, a, b);
    assert.ok(Math.abs(exact - numeric) <= 1e-9 * exact + 1e-6, `simpson s=${s} d=${d}: ${exact} vs ${numeric}`);
    // p is increasing, so the left/right Riemann sums bracket the integral.
    assert.ok(riemann(price, a, b, 400, 'left') <= exact + 1e-6);
    assert.ok(riemann(price, a, b, 400, 'right') >= exact - 1e-6);
    // The PRP's own closed forms (§4.1), evaluated in floating point.
    const deltaTokens = Number(d) / 100;
    const sTokens = Number(s) / 100;
    const prpCost = P0 * deltaTokens + K * (sTokens * deltaTokens + deltaTokens ** 2 / 2);
    assert.ok(Math.abs(prpCost - exact) <= 1e-9 * exact + 1e-6, `C formula s=${s} d=${d}`);
    const top = Number(s + d) / 100;
    const prpRefund = P0 * deltaTokens + K * (top * deltaTokens - deltaTokens ** 2 / 2);
    assert.ok(Math.abs(prpRefund - exact) <= 1e-9 * exact + 1e-6, `Ref formula s=${s} d=${d}`);
  }
});

test('tokens-for-HBAR matches the closed form Δ = (−a + sqrt(a² + 2KX)) / K', () => {
  for (const [s] of CASES) {
    for (const budget of [1n, 1_000_000n, 100_000_000n, 2_000_000_000n, 50_000_000_000n]) {
      const a = price(Number(s) / 100);
      const delta = (-a + Math.sqrt(a * a + 2 * K * Number(budget))) / K;
      const units = maxUnitsForBudget(C, s, budget);
      // The budget is a whole number of tinybars, so units = floor(Δ·100) exactly;
      // allow one unit either way for floating-point error in the closed form.
      const expected = BigInt(Math.floor(delta * 100));
      assert.ok(
        units >= expected - 1n && units <= expected + 1n,
        `s=${s} X=${budget}: ${units} vs closed form ${delta * 100}`,
      );
    }
  }
});

test('rounding: players are charged up and paid down, never the other way', () => {
  for (const [s, d] of CASES) {
    const buy = curveArea(C, s, s + d);
    const cost = buyCost(C, s, d);
    assert.ok(cost * buy.den >= buy.num && (cost - 1n) * buy.den < buy.num, 'cost = ceil(area)');

    const sell = curveArea(C, s + d - d, s + d);
    const refund = sellRefund(C, s + d, d);
    assert.ok(refund * sell.den <= sell.num && (refund + 1n) * sell.den > sell.num, 'refund = floor(area)');

    // Buying and selling straight back (no tax) can never make the player money.
    assert.ok(refund <= cost && cost - refund <= 1n);
  }
});

test('maxUnitsForBudget is exactly the largest affordable amount', () => {
  for (const [s] of CASES) {
    for (const budget of [0n, 1n, 9_999n, 10_000n, 123_456_789n, 2_000_000_000n]) {
      const units = maxUnitsForBudget(C, s, budget);
      assert.ok(buyCost(C, s, units) <= budget, `affordable s=${s} X=${budget}`);
      assert.ok(buyCost(C, s, units + 1n) > budget, `maximal s=${s} X=${budget}`);
    }
  }
});

test('PRP defaults: worked buy and sell examples', () => {
  // 100 DIAM from s = 0: 100·P0 + K·100²/2 = 100,000,000 + 100,000 tinybars.
  assert.equal(buyCost(C, 0n, 10_000n), 100_100_000n);
  assert.equal(spotPriceTinybars(C, 0n), 1_000_000n);
  assert.equal(spotPriceTinybars(C, 10_000n), 1_002_000n);

  // 1 HBAR from s = 0 buys 99.90 DIAM for 99,999,801 tinybars (ceil of 99,999,800.1).
  const buy = quoteBuy(C, { circulatingUnits: 0n, houseUnits: 1_000_000_000n, budgetTinybars: 100_000_000n });
  assert.equal(buy.units, 9_990n);
  assert.equal(buy.costTinybars, 99_999_801n);

  // HOUSE's inventory caps a buy.
  const capped = quoteBuy(C, { circulatingUnits: 0n, houseUnits: 500n, budgetTinybars: 100_000_000n });
  assert.equal(capped.units, 500n);
  assert.equal(capped.costTinybars, buyCost(C, 0n, 500n));

  // Sell 10 DIAM at s = 100 DIAM: POT gets 2, HOUSE gets 8, refund = Ref(8) at s = 100.
  const sell = quoteSell(C, { circulatingUnits: 10_000n, units: 1_000n, tax: TAX });
  assert.equal(sell.taxUnits, 200n);
  assert.equal(sell.houseReceivesUnits, 800n);
  assert.equal(sell.refundTinybars, 8_015_360n);
  assert.equal(sell.priceAfter, spotPriceTinybars(C, 9_200n));
});

test('exit tax rounds down like Hedera fractional fees', () => {
  assert.equal(exitTax(1_000n, TAX), 200n);
  assert.equal(exitTax(4n, TAX), 0n);
  assert.equal(exitTax(5n, TAX), 1n);
  assert.equal(exitTax(0n, TAX), 0n);
});

test('out-of-range inputs are rejected', () => {
  assert.throws(() => buyCost(C, 0n, -1n), RangeError);
  assert.throws(() => sellRefund(C, 100n, 101n), RangeError);
  assert.equal(maxUnitsForBudget(C, 0n, 0n), 0n);
});

test('cash-out window: with NO_TAX a sell pays no tax and HOUSE receives every token', () => {
  const sell = quoteSell(C, { circulatingUnits: 10_000n, units: 1_000n, tax: NO_TAX });
  assert.equal(sell.taxUnits, 0n);
  assert.equal(sell.houseReceivesUnits, 1_000n);
  assert.equal(sell.refundTinybars, sellRefund(C, 10_000n, 1_000n));
  assert.ok(sell.refundTinybars > quoteSell(C, { circulatingUnits: 10_000n, units: 1_000n, tax: TAX }).refundTinybars);
});
