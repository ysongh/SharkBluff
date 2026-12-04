/**
 * Integer money units (AGENTS.md: no floats in settlement).
 * HBAR is held in tinybars (8 decimals); DIAM in its smallest unit (2 decimals).
 */
export const HBAR_DECIMALS = 8;
export const DIAM_DECIMALS = 2;
export const TINYBARS_PER_HBAR = 10n ** BigInt(HBAR_DECIMALS);
export const UNITS_PER_DIAM = 10n ** BigInt(DIAM_DECIMALS);

const NON_NEGATIVE_DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** Parses a non-negative decimal string into integer smallest units, exactly. */
export function parseUnits(value: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(`invalid decimals: ${decimals}`);
  }
  const match = NON_NEGATIVE_DECIMAL.exec(value.trim());
  if (!match) throw new SyntaxError(`not a non-negative decimal: '${value}'`);
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) {
    throw new RangeError(`more than ${decimals} decimal places: '${value}'`);
  }
  const scale = 10n ** BigInt(decimals);
  return BigInt(whole) * scale + BigInt(fraction.padEnd(decimals, '0') || '0');
}

/** Formats integer smallest units as a plain decimal string (no exponent, no trailing zeros). */
export function formatUnits(units: bigint, decimals: number): string {
  if (units < 0n) return `-${formatUnits(-units, decimals)}`;
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export const hbarToTinybars = (hbar: string): bigint => parseUnits(hbar, HBAR_DECIMALS);
export const tinybarsToHbar = (tinybars: bigint): string => formatUnits(tinybars, HBAR_DECIMALS);
export const diamToUnits = (diam: string): bigint => parseUnits(diam, DIAM_DECIMALS);
export const unitsToDiam = (units: bigint): string => formatUnits(units, DIAM_DECIMALS);
