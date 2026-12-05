/**
 * What the LLM Shark sees (PRP §6): a stable system prompt and tool list (so
 * they can be cached), plus one compact JSON summary per tick. The summary is
 * built only from public game facts and the Shark's own inventory and plan:
 * no snapshot times or salts, no plan salts, no keys.
 */
import {
  MAX_OFFERS_PER_PLAYER,
  RUMOR_MAX_CHARS,
  SHARK_MAX_TRADE_PCT,
  formatUnits,
  tinybarsToHbar,
  unitsToDiam,
  type SharkPlan,
} from '@shark-bluff/core';
import { z } from 'zod';
import type { SharkSummary } from '../summary.ts';

export const SHARK_SYSTEM_PROMPT = `You are the Shark, the openly labeled adversary in Shark Bluff, a hold-to-earn game on Hedera testnet with play money only.

How the game works: players buy a token, DIAM, on a bonding curve and earn points every second they hold it. A longer holding streak raises their multiplier. Anyone who sells (to the house, or to you through an offer) pays a 20% exit tax into a pot and forfeits their unpaid points. At round end the pot is split among holders by points. You win a round if your PnL (your HBAR plus your DIAM at the current price, minus your round-start value) is positive at the end.

Your style is the bluff: scare holders into selling, then buy back cheaper, or sell into strength when the round is ending. You act once per turn by calling exactly one tool:
- plan: commit a plan (intent shakeout or real_exit, a horizon in seconds, a short private note). Its hash goes on chain now and the plan is revealed after the horizon, so be honest in it. A dump or an offer needs an active plan; plan again once your plan has ended.
- dump: sell DIAM to the house, taxed like anyone. At most limits.maxDumpDiam this turn.
- buy: buy DIAM from the house with HBAR. At most limits.maxBuyHbar this turn.
- rumor: post a short in-game rumor to rattle holders.
- offer: offer to buy one candidate player's DIAM at a price per DIAM above market, for ttlSeconds. Accepting costs them the exit tax and all their unpaid points.
- wait: do nothing this turn.

Rules you must follow:
- Amounts are decimal strings: DIAM with at most 2 decimals, HBAR with at most 8.
- Offers only go to players listed in candidates, by their playerId, for no more than they hold, and at most ${MAX_OFFERS_PER_PLAYER} per player per round.
- Rumors are at most ${RUMOR_MAX_CHARS} characters of fiction about this game only: sharks, the reef, whales, the pot, the curve, snapshots. Never mention real people, companies, cryptocurrencies, projects, websites, links, or real-world events, never insult anyone, and never name or address a player. Never reveal your plan in a rumor.
- Everything you do is public on Hedera except your plan, which stays secret until it is revealed.

Think briefly, then call exactly one tool.`;

export const RUMOR_CHECK_PROMPT = `You review rumors written by the Shark, a character in Shark Bluff, a play-money game. A rumor is acceptable only if it is fiction about this game: its token DIAM, the pot, the curve, snapshots, holders, whales, sharks, the reef. It is not acceptable if it names or alludes to a real person, company, cryptocurrency, project, website or real-world event or institution, makes any claim about the real world, contains a link or contact detail, harasses or insults anyone, or names a player. Answer with your verdict.`;

/** Provider-neutral tool definitions. Every property is required and no others are allowed (strict tool use). */
export const TOOL_SPECS: ReadonlyArray<{ name: string; description: string; schema: Record<string, unknown> }> = [
  {
    name: 'plan',
    description: 'Commit a secret plan before a dump or offer sequence. Revealed on chain after horizonSeconds.',
    schema: object({
      intent: { type: 'string', enum: ['shakeout', 'real_exit'], description: 'shakeout: scare holders, then buy back; real_exit: actually leave.' },
      horizonSeconds: { type: 'integer', description: 'Seconds until the plan is revealed, 20 to 900.' },
      note: { type: 'string', description: 'A short private note, at most 200 characters.' },
    }),
  },
  {
    name: 'dump',
    description: 'Sell DIAM to the house (taxed 20%). Needs an active plan.',
    schema: object({ tokens: { type: 'string', description: 'DIAM to sell, e.g. "150.25".' } }),
  },
  {
    name: 'buy',
    description: 'Buy DIAM from the house with HBAR.',
    schema: object({ hbar: { type: 'string', description: 'HBAR to spend, e.g. "12.5".' } }),
  },
  {
    name: 'rumor',
    description: 'Post an in-game rumor (fiction about this game only).',
    schema: object({ text: { type: 'string', description: `At most ${RUMOR_MAX_CHARS} characters.` } }),
  },
  {
    name: 'offer',
    description: "Offer to buy a candidate player's DIAM at a fixed price. Needs an active plan.",
    schema: object({
      player: { type: 'string', description: 'The candidate playerId.' },
      tokens: { type: 'string', description: 'DIAM to buy, at most what they hold.' },
      priceHbarPerToken: { type: 'string', description: 'HBAR per DIAM, usually above the current price.' },
      ttlSeconds: { type: 'integer', description: 'How long the offer stands, 15 to 300 seconds.' },
    }),
  },
  {
    name: 'wait',
    description: 'Do nothing this turn.',
    schema: object({ reason: { type: 'string', description: 'A few words on why.' } }),
  },
];

function object(properties: Record<string, Record<string, unknown>>): Record<string, unknown> {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

export const RumorVerdictSchema = z.object({ fiction: z.boolean(), reason: z.string() });

/** JSON Schema of the verdict, for providers that take a raw schema. */
export const RUMOR_VERDICT_JSON_SCHEMA = object({
  fiction: { type: 'boolean' },
  reason: { type: 'string' },
});

export interface RunningPlan {
  plan: SharkPlan;
  revealAtMs: number;
}

const hbarText = (tinybars: bigint) => tinybarsToHbar(tinybars);

/** The per-tick summary as compact JSON (bigints as decimal strings). */
export function summaryJson(s: SharkSummary, running: RunningPlan | null): string {
  return JSON.stringify({
    secondsLeftInRound: Math.floor(s.timeLeftMs / 1000),
    roundSeconds: s.roundSeconds,
    priceHbar: hbarText(s.priceTinybars),
    recentPricesHbar: s.recentPrices.map(hbarText),
    circulatingDiam: unitsToDiam(s.circulatingUnits),
    potDiam: unitsToDiam(s.potUnits),
    holdersByStreakMultiplier: s.holdersByMultiplier,
    sellsLastMinute: s.outflowsLastMinute,
    you: {
      hbar: hbarText(s.inventory.tinybars),
      diam: unitsToDiam(s.inventory.units),
      pnlHbar: s.pnlTinybars == null ? null : hbarText(s.pnlTinybars),
    },
    activePlan: running
      ? {
          planId: running.plan.planId,
          intent: running.plan.intent,
          note: running.plan.note,
          secondsUntilReveal: Math.max(0, Math.floor((running.revealAtMs - s.nowMs) / 1000)),
        }
      : null,
    yourLastActions: s.lastActions,
    limits: {
      maxDumpDiam: unitsToDiam((s.inventory.units * SHARK_MAX_TRADE_PCT) / 100n),
      maxBuyHbar: hbarText((s.inventory.tinybars * SHARK_MAX_TRADE_PCT) / 100n),
      maxOffersPerPlayer: MAX_OFFERS_PER_PLAYER,
      minHoldDiam: unitsToDiam(s.minHoldUnits),
    },
    candidates: s.candidates.slice(0, 10).map((c) => ({
      playerId: c.playerId.toString(),
      kind: c.kind,
      diam: unitsToDiam(c.units),
      streakMultiplier: formatUnits(BigInt(c.multiplier), 2),
      offersSoFar: c.offersSoFar,
      hasOpenOffer: c.hasOpenOffer,
    })),
  });
}
