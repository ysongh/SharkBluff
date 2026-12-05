/**
 * PRP §4.1: HOUSE makes a market on a linear bonding curve, p(s) = P0 + K·s,
 * with s the circulating supply in whole DIAM (TOTAL − HOUSE balance; POT's
 * tokens count as circulating). Amounts are integers: DIAM in units (0.01),
 * HBAR in tinybars. Buys charge ceil(cost); refunds pay floor(value).
 */
import { ceilDiv, floorDiv, isqrt, minBig, parseDecimalRatio, ratio, type Ratio } from './bigmath.ts';
import { TINYBARS_PER_HBAR, UNITS_PER_DIAM } from './units.ts';

export interface CurveParams {
  /** P0: tinybars per whole DIAM at zero circulating supply. */
  p0: Ratio;
  /** K: tinybars per whole DIAM, per whole DIAM in circulation. */
  k: Ratio;
}

export interface Tax {
  num: bigint;
  den: bigint;
}

/** PRP §4.9: during the cash-out window the token carries no custom fee. */
export const NO_TAX: Tax = { num: 0n, den: 1n };

/** From the env form (§13: P0 = 0.01 HBAR, K = 2e-7 HBAR) to exact tinybar ratios. */
export function curveParamsFromHbar(p0Hbar: string, kHbar: string): CurveParams {
  const toTinybars = (value: string): Ratio => {
    const r = parseDecimalRatio(value);
    return ratio(r.num * TINYBARS_PER_HBAR, r.den);
  };
  const p0 = toTinybars(p0Hbar);
  const k = toTinybars(kHbar);
  if (p0.num <= 0n) throw new RangeError('P0 must be positive');
  return { p0, k };
}

const U = UNITS_PER_DIAM;

/**
 * The exact tinybar value of ∫ p(x) dx from `fromUnits` to `toUnits`, as a
 * numerator over a fixed positive denominator. In whole DIAM:
 * P0·(b − a) + K·(b² − a²)/2, which is the PRP's C (buy) and Ref (refund).
 */
export function curveArea(c: CurveParams, fromUnits: bigint, toUnits: bigint): Ratio {
  const den = c.p0.den * c.k.den * 2n * U * U;
  const num =
    c.p0.num * c.k.den * 2n * U * (toUnits - fromUnits) +
    c.k.num * c.p0.den * (toUnits * toUnits - fromUnits * fromUnits);
  return { num, den };
}

/** Exact spot price at `circulatingUnits`, tinybars per whole DIAM. */
export function spotPrice(c: CurveParams, circulatingUnits: bigint): Ratio {
  return ratio(c.p0.num * c.k.den * U + c.k.num * circulatingUnits * c.p0.den, c.p0.den * c.k.den * U);
}

/** Spot price rounded down to whole tinybars per DIAM (display only). */
export function spotPriceTinybars(c: CurveParams, circulatingUnits: bigint): bigint {
  const p = spotPrice(c, circulatingUnits);
  return floorDiv(p.num, p.den);
}

/** Tinybars a player pays for `units` DIAM bought from HOUSE: rounded UP. */
export function buyCost(c: CurveParams, circulatingUnits: bigint, units: bigint): bigint {
  if (units < 0n) throw new RangeError('units must be non-negative');
  const a = curveArea(c, circulatingUnits, circulatingUnits + units);
  return ceilDiv(a.num, a.den);
}

/** Tinybars HOUSE refunds when it receives `units` DIAM: rounded DOWN. */
export function sellRefund(c: CurveParams, circulatingUnits: bigint, units: bigint): bigint {
  if (units < 0n || units > circulatingUnits) throw new RangeError('refund units out of range');
  const a = curveArea(c, circulatingUnits - units, circulatingUnits);
  return floorDiv(a.num, a.den);
}

/**
 * The most DIAM units whose rounded-up cost fits in `budgetTinybars`: the PRP's
 * Δ = (−a + sqrt(a² + 2KX)) / K solved exactly, then nudged to the exact boundary.
 */
export function maxUnitsForBudget(c: CurveParams, circulatingUnits: bigint, budgetTinybars: bigint): bigint {
  if (budgetTinybars <= 0n) return 0n;
  const den = c.p0.den * c.k.den * 2n * U * U;
  // area numerator as a quadratic in d: alpha·d² + beta·d (see curveArea with b = s + d)
  const alpha = c.k.num * c.p0.den;
  const beta = c.p0.num * c.k.den * 2n * U + 2n * circulatingUnits * c.k.num * c.p0.den;
  const limit = budgetTinybars * den;
  const fits = (d: bigint) => alpha * d * d + beta * d <= limit;
  let d = alpha === 0n ? limit / beta : (isqrt(beta * beta + 4n * alpha * limit) - beta) / (2n * alpha);
  if (d < 0n) d = 0n;
  while (fits(d + 1n)) d += 1n;
  while (d > 0n && !fits(d)) d -= 1n;
  return d;
}

export interface BuyQuote {
  units: bigint;
  costTinybars: bigint;
  priceBefore: bigint;
  priceAfter: bigint;
}

/** A buy of up to `budgetTinybars`, capped by HOUSE's inventory. The player pays only `costTinybars`. */
export function quoteBuy(
  c: CurveParams,
  q: { circulatingUnits: bigint; houseUnits: bigint; budgetTinybars: bigint },
): BuyQuote {
  const units = minBig(maxUnitsForBudget(c, q.circulatingUnits, q.budgetTinybars), q.houseUnits);
  return {
    units,
    costTinybars: buyCost(c, q.circulatingUnits, units),
    priceBefore: spotPriceTinybars(c, q.circulatingUnits),
    priceAfter: spotPriceTinybars(c, q.circulatingUnits + units),
  };
}

/**
 * PRP §4.2 exit tax on a token transfer a player sends. Hedera computes a
 * fractional fee as amount·num/den rounded down; the receiver gets the rest.
 */
export function exitTax(units: bigint, tax: Tax): bigint {
  if (units < 0n) throw new RangeError('units must be non-negative');
  return (units * tax.num) / tax.den;
}

export interface SellQuote {
  units: bigint;
  /** To POT (the fractional fee). */
  taxUnits: bigint;
  /** R = N − tax: what HOUSE actually receives. */
  houseReceivesUnits: bigint;
  /** Ref(R), rounded down. */
  refundTinybars: bigint;
  priceBefore: bigint;
  priceAfter: bigint;
}

/** PRP §4.2: selling N gives POT 0.2·N, HOUSE 0.8·N, and refunds Ref(R = 0.8·N). */
export function quoteSell(c: CurveParams, q: { circulatingUnits: bigint; units: bigint; tax: Tax }): SellQuote {
  const taxUnits = exitTax(q.units, q.tax);
  const houseReceivesUnits = q.units - taxUnits;
  return {
    units: q.units,
    taxUnits,
    houseReceivesUnits,
    refundTinybars: sellRefund(c, q.circulatingUnits, houseReceivesUnits),
    priceBefore: spotPriceTinybars(c, q.circulatingUnits),
    priceAfter: spotPriceTinybars(c, q.circulatingUnits - houseReceivesUnits),
  };
}
