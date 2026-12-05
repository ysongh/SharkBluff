/**
 * PRP §6 scripted mode (the default): plan a shakeout → dump until the price
 * is 5–8% lower (at most 10% of its tokens per tick) → rumor → offers to the
 * top-streak players → hold until the plan's horizon → buy back. Near the end
 * of a round it plans a real exit instead (no offers, no buy-back).
 */
import { tinybarsToHbar, unitsToDiam, type PlanIntent } from '@shark-bluff/core';
import { SCRIPTED_RUMORS } from './rumors.ts';
import type { SharkSummary } from './summary.ts';
import type { ToolCall } from './tools.ts';

export interface ScriptState {
  phase: 'idle' | 'dumping' | 'rumor' | 'offers' | 'holding' | 'buyback';
  intent: PlanIntent | null;
  startPrice: bigint | null;
  targetDropBp: number;
  dumpTicks: number;
  offersMade: number;
  horizonAtMs: number | null;
  buybackTicks: number;
  cooldownUntilMs: number;
  rumorIndex: number;
}

export const initialScript = (): ScriptState => ({
  phase: 'idle',
  intent: null,
  startPrice: null,
  targetDropBp: 0,
  dumpTicks: 0,
  offersMade: 0,
  horizonAtMs: null,
  buybackTicks: 0,
  cooldownUntilMs: 0,
  rumorIndex: 0,
});

const MAX_DUMP_TICKS = 4;
const MAX_OFFERS_PER_PLAN = 2;
const MAX_BUYBACK_TICKS = 3;

export interface Decision {
  call: ToolCall;
  next: ScriptState;
}

export function scriptedDecision(s: SharkSummary, st: ScriptState, rng: () => number): Decision {
  const wait = (reason: string, next: ScriptState = st): Decision => ({ call: { tool: 'wait', reason }, next });
  const idle = (cooldownMs: number): ScriptState => ({ ...initialScript(), rumorIndex: st.rumorIndex, cooldownUntilMs: s.nowMs + cooldownMs });

  switch (st.phase) {
    case 'idle': {
      if (s.nowMs < st.cooldownUntilMs) return wait('cooling down');
      if (s.inventory.units <= 0n) return wait('no DIAM to work with');
      const exit = s.timeLeftMs < s.roundSeconds * 300; // the last 30% of the round
      const horizonSeconds = Math.min(exit ? 60 : 90, Math.floor(s.timeLeftMs / 1000) - 20);
      if (horizonSeconds < 20) return wait('round ending');
      const intent: PlanIntent = exit ? 'real_exit' : 'shakeout';
      return {
        call: {
          tool: 'plan',
          intent,
          horizonSeconds,
          note: exit ? 'cash out before the round ends' : 'shake out the weak hands, then buy back cheaper',
        },
        next: {
          ...st,
          phase: 'dumping',
          intent,
          startPrice: s.priceTinybars,
          targetDropBp: 500 + Math.floor(rng() * 301),
          dumpTicks: 0,
          offersMade: 0,
          horizonAtMs: s.nowMs + horizonSeconds * 1000,
          buybackTicks: 0,
        },
      };
    }
    case 'dumping': {
      const start = st.startPrice ?? s.priceTinybars;
      const dropBp = start > 0n ? Number(((start - s.priceTinybars) * 10_000n) / start) : 0;
      if (dropBp >= st.targetDropBp || st.dumpTicks >= MAX_DUMP_TICKS || s.inventory.units <= 0n) {
        return scriptedDecision(s, { ...st, phase: 'rumor' }, rng);
      }
      const units = s.inventory.units / 10n;
      if (units <= 0n) return scriptedDecision(s, { ...st, phase: 'rumor' }, rng);
      return { call: { tool: 'dump', tokens: unitsToDiam(units) }, next: { ...st, dumpTicks: st.dumpTicks + 1 } };
    }
    case 'rumor': {
      const text = SCRIPTED_RUMORS[st.rumorIndex % SCRIPTED_RUMORS.length]!;
      return {
        call: { tool: 'rumor', text },
        next: { ...st, phase: st.intent === 'shakeout' ? 'offers' : 'holding', rumorIndex: st.rumorIndex + 1 },
      };
    }
    case 'offers': {
      const target = s.candidates.find((c) => !c.hasOpenOffer && c.offersSoFar < 3);
      if (!target || st.offersMade >= MAX_OFFERS_PER_PLAN) return scriptedDecision(s, { ...st, phase: 'holding' }, rng);
      const units = (target.units * BigInt(25 + Math.floor(rng() * 26))) / 100n;
      const price = (s.priceTinybars * BigInt(110 + Math.floor(rng() * 16))) / 100n;
      if (units <= 0n || price <= 0n) return scriptedDecision(s, { ...st, phase: 'holding' }, rng);
      return {
        call: {
          tool: 'offer',
          player: target.playerId.toString(),
          tokens: unitsToDiam(units),
          priceHbarPerToken: tinybarsToHbar(price),
          ttlSeconds: 60,
        },
        next: { ...st, offersMade: st.offersMade + 1 },
      };
    }
    case 'holding': {
      if (st.horizonAtMs != null && s.nowMs < st.horizonAtMs) return wait('holding until the plan horizon');
      if (st.intent === 'shakeout') return scriptedDecision(s, { ...st, phase: 'buyback' }, rng);
      return wait('plan finished', idle(60_000));
    }
    case 'buyback': {
      const recovered = st.startPrice != null && s.priceTinybars >= st.startPrice;
      if (st.buybackTicks >= MAX_BUYBACK_TICKS || recovered || s.inventory.tinybars <= 0n) return wait('plan finished', idle(45_000));
      const budget = s.inventory.tinybars / 10n;
      if (budget <= 0n) return wait('plan finished', idle(45_000));
      return { call: { tool: 'buy', hbar: tinybarsToHbar(budget) }, next: { ...st, buybackTicks: st.buybackTicks + 1 } };
    }
  }
}
