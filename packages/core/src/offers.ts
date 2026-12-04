/**
 * PRP §6 `offer`: the Shark offers to buy a player's DIAM at a fixed price.
 * Accepting is one atomic transfer: player DIAM → SHARK (taxed 20% to POT),
 * SHARK HBAR → player. Payment is for every token the player sends.
 */
import { exitTax, type Tax } from './curve.ts';
import { UNITS_PER_DIAM } from './units.ts';

/** §6: at most 3 offers per player per round. */
export const MAX_OFFERS_PER_PLAYER = 3;

export interface OfferAcceptQuote {
  units: bigint;
  taxUnits: bigint;
  sharkReceivesUnits: bigint;
  /** Rounded down: what the player receives. */
  playerReceivesTinybars: bigint;
}

export function quoteOfferAccept(p: { units: bigint; priceTinybarsPerToken: bigint; tax: Tax }): OfferAcceptQuote {
  if (p.units <= 0n) throw new RangeError('offer units must be positive');
  if (p.priceTinybarsPerToken <= 0n) throw new RangeError('offer price must be positive');
  const taxUnits = exitTax(p.units, p.tax);
  return {
    units: p.units,
    taxUnits,
    sharkReceivesUnits: p.units - taxUnits,
    playerReceivesTinybars: (p.units * p.priceTinybarsPerToken) / UNITS_PER_DIAM,
  };
}
