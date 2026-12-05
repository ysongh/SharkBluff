/**
 * PRP §4.10 bot personas, as pure decisions (no I/O):
 * paper sells on any 5% dip; diamond never sells (the runner also has it take
 * an M lock early in each round); swing trades at random; herd follows the
 * majority of the last minute's trades.
 */
export type Persona = 'paper' | 'diamond' | 'swing' | 'herd';
export const PERSONAS: readonly Persona[] = ['paper', 'diamond', 'swing', 'herd'];

export const personaOf = (handle: string): Persona | null =>
  (/^bot-(paper|diamond|swing|herd)-\d+$/.exec(handle)?.[1] as Persona | undefined) ?? null;

export interface BotView {
  units: bigint;
  tinybars: bigint;
  price: bigint;
  /** Highest price of the last 60 s. */
  peak60s: bigint;
  buys60s: number;
  sells60s: number;
}

export type BotMove = { action: 'buy'; tinybars: bigint } | { action: 'sell'; units: bigint } | { action: 'wait' };

const HBAR = 100_000_000n;
/** Bots keep 1 HBAR in reserve. */
const RESERVE = HBAR;

function buy(v: BotView, base: bigint, rng: () => number): BotMove {
  const spendable = v.tinybars - RESERVE;
  const amount = base + BigInt(Math.floor(rng() * Number(HBAR)));
  const budget = amount < spendable ? amount : spendable;
  return budget >= HBAR / 10n ? { action: 'buy', tinybars: budget } : { action: 'wait' };
}

function sellShare(v: BotView, minPct: number, maxPct: number, rng: () => number): BotMove {
  const pct = BigInt(minPct + Math.floor(rng() * (maxPct - minPct + 1)));
  const units = (v.units * pct) / 100n;
  return units > 0n ? { action: 'sell', units } : { action: 'wait' };
}

export function decideBot(persona: Persona, v: BotView, rng: () => number): BotMove {
  switch (persona) {
    case 'paper':
      // "sells on any 5% dip": price <= 95% of the last minute's high
      if (v.units > 0n && v.price * 100n <= v.peak60s * 95n) return { action: 'sell', units: v.units };
      if (v.units === 0n && rng() < 0.5) return buy(v, HBAR, rng);
      return { action: 'wait' };
    case 'diamond':
      if (v.units === 0n) return buy(v, 3n * HBAR, rng);
      return rng() < 0.15 ? buy(v, HBAR, rng) : { action: 'wait' };
    case 'swing': {
      const r = rng();
      if (r < 0.35) return buy(v, HBAR, rng);
      if (r < 0.7) return sellShare(v, 20, 50, rng);
      return { action: 'wait' };
    }
    case 'herd':
      if (v.buys60s > v.sells60s) return buy(v, HBAR, rng);
      if (v.sells60s > v.buys60s) return sellShare(v, 30, 60, rng);
      return { action: 'wait' };
  }
}
