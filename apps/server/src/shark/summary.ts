/** The compact state the Shark decides from each tick (PRP §6 "Loop"). */
import { streakMultiplier } from '@shark-bluff/core';
import { tradesSince } from '../db/repos/ledger.ts';
import { offerCount, openOffersOf } from '../db/repos/offers.ts';
import { readyPlayers } from '../db/repos/players.ts';
import { allPositions } from '../db/repos/positions.ts';
import type { RoundRow } from '../db/repos/rounds.ts';
import { streaksOfRound } from '../db/repos/streaks.ts';
import type { GameDeps } from '../game/deps.ts';
import { toMs } from '../lib/util.ts';

export interface OfferCandidate {
  playerId: bigint;
  handle: string;
  kind: 'human' | 'bot';
  units: bigint;
  multiplier: number;
  offersSoFar: number;
  hasOpenOffer: boolean;
}

export interface SharkSummary {
  nowMs: number;
  roundId: bigint;
  roundSeconds: number;
  timeLeftMs: number;
  priceTinybars: bigint;
  recentPrices: bigint[];
  circulatingUnits: bigint;
  potUnits: bigint;
  holdersByMultiplier: Record<string, number>;
  outflowsLastMinute: number;
  inventory: { tinybars: bigint; units: bigint };
  pnlTinybars: bigint | null;
  lastActions: string[];
  /** Top-streak holders of >= MIN_HOLD, humans first, then by multiplier and size. */
  candidates: OfferCandidate[];
  minHoldUnits: bigint;
  handles: string[];
}

export async function buildSummary(
  d: GameDeps,
  round: RoundRow,
  nowMs: number,
  lastActions: string[],
  pnlTinybars: bigint | null,
): Promise<SharkSummary> {
  const roundSeconds = d.rounds.roundSeconds(round);
  const [players, positions, streaks, recent] = await Promise.all([
    readyPlayers(d.pool),
    allPositions(d.pool),
    streaksOfRound(d.pool, round.id),
    tradesSince(d.pool, nowMs - 60_000),
  ]);
  const byId = new Map(positions.map((p) => [p.player_id, p]));
  const holdersByMultiplier: Record<string, number> = {};
  const candidates: OfferCandidate[] = [];
  for (const player of players) {
    const units = byId.get(player.id)?.token_units ?? 0n;
    if (units <= 0n) continue;
    const start = streaks.get(player.id)?.streakStartMs ?? null;
    const multiplier = start == null ? 100 : streakMultiplier(start, nowMs, roundSeconds);
    holdersByMultiplier[(multiplier / 100).toString()] = (holdersByMultiplier[(multiplier / 100).toString()] ?? 0) + 1;
    // A locked player is frozen on Hedera and could not accept an offer.
    if (units >= d.game.minHoldUnits && !byId.get(player.id)?.chain_frozen) {
      candidates.push({
        playerId: player.id,
        handle: player.handle,
        kind: player.kind,
        units,
        multiplier,
        offersSoFar: await offerCount(d.pool, round.id, player.id),
        hasOpenOffer: (await openOffersOf(d.pool, player.id, nowMs)).length > 0,
      });
    }
  }
  candidates.sort((a, b) =>
    a.kind !== b.kind ? (a.kind === 'human' ? -1 : 1) : b.multiplier - a.multiplier || (b.units > a.units ? 1 : b.units < a.units ? -1 : 0),
  );
  return {
    nowMs,
    roundId: round.id,
    roundSeconds,
    timeLeftMs: Math.max(0, toMs(round.end_ms)! - nowMs),
    priceTinybars: d.market.priceTinybars,
    recentPrices: d.market.points.slice(-10).map((p) => p.price),
    circulatingUnits: d.market.circulatingUnits,
    potUnits: d.market.potUnits,
    holdersByMultiplier,
    outflowsLastMinute: recent.filter((t) => t.kind === 'sell' || t.kind === 'offer_accept').length,
    inventory: { tinybars: d.shark.tinybars, units: d.shark.units },
    pnlTinybars,
    lastActions,
    candidates,
    minHoldUnits: d.game.minHoldUnits,
    handles: players.map((p) => p.handle),
  };
}
