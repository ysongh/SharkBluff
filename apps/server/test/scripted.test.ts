import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialScript, scriptedDecision, type ScriptState } from '../src/shark/scripted.ts';
import type { SharkSummary } from '../src/shark/summary.ts';
import { parseToolCall } from '../src/shark/tools.ts';

const summary = (over: Partial<SharkSummary> = {}): SharkSummary => ({
  nowMs: 1_000_000,
  roundId: 1n,
  roundSeconds: 600,
  timeLeftMs: 500_000,
  priceTinybars: 1_400_000n,
  recentPrices: [],
  circulatingUnits: 2_050_000n,
  potUnits: 0n,
  holdersByMultiplier: {},
  outflowsLastMinute: 0,
  inventory: { tinybars: 20_000_000_000n, units: 2_000_000n },
  pnlTinybars: 0n,
  lastActions: [],
  candidates: [{ playerId: 7n, handle: 'alice', kind: 'human', units: 20_000n, multiplier: 200, offersSoFar: 0, hasOpenOffer: false }],
  minHoldUnits: 1_000n,
  handles: ['alice'],
  ...over,
});
const rng = () => 0.5;

test('scripted Shark: plan → dump until 5–8% lower → rumor → offers → hold → buy back', () => {
  let st: ScriptState = initialScript();
  let s = summary();
  let d = scriptedDecision(s, st, rng);
  assert.equal(d.call.tool, 'plan');
  if (d.call.tool === 'plan') assert.equal(d.call.intent, 'shakeout');
  st = d.next;
  assert.equal(st.targetDropBp, 650);

  d = scriptedDecision(s, st, rng);
  assert.deepEqual(d.call, { tool: 'dump', tokens: '2000' }); // 10% of 20,000 DIAM
  st = d.next;

  // The price is now 7% lower: stop dumping, spread a rumor.
  s = summary({ priceTinybars: 1_302_000n });
  d = scriptedDecision(s, st, rng);
  assert.equal(d.call.tool, 'rumor');
  st = d.next;

  d = scriptedDecision(s, st, rng);
  assert.equal(d.call.tool, 'offer');
  if (d.call.tool === 'offer') {
    assert.equal(d.call.player, '7');
    assert.equal(d.call.tokens, '76'); // 25% + floor(0.5 × 26)% = 38% of 200 DIAM
    assert.ok(Number(d.call.priceHbarPerToken) > 0.01302); // above market
  }
  st = d.next;

  // No more candidates without an open offer: hold until the horizon.
  s = summary({ priceTinybars: 1_302_000n, candidates: [] });
  d = scriptedDecision(s, st, rng);
  assert.equal(d.call.tool, 'wait');
  st = d.next;
  assert.equal(st.phase, 'holding');

  d = scriptedDecision(summary({ nowMs: st.horizonAtMs!, priceTinybars: 1_302_000n, candidates: [] }), st, rng);
  assert.equal(d.call.tool, 'buy');
  if (d.call.tool === 'buy') assert.equal(d.call.hbar, '20'); // 10% of its HBAR
});

test('near the end of a round the Shark plans a real exit without offers or a buy-back', () => {
  const d = scriptedDecision(summary({ timeLeftMs: 150_000 }), initialScript(), rng);
  assert.equal(d.call.tool, 'plan');
  if (d.call.tool === 'plan') assert.equal(d.call.intent, 'real_exit');
  assert.equal(scriptedDecision(summary({ timeLeftMs: 30_000 }), initialScript(), rng).call.tool, 'wait');
});

test('tool calls are validated; anything invalid becomes wait', () => {
  assert.equal(parseToolCall({ tool: 'dump', tokens: '12.5' }).valid, true);
  for (const bad of [
    { tool: 'dump', tokens: '-1' },
    { tool: 'dump', tokens: '1.234' },
    { tool: 'rumor', text: 'x'.repeat(201) },
    { tool: 'offer', player: 'alice', tokens: '1', priceHbarPerToken: '1', ttlSeconds: 60 },
    { tool: 'plan', intent: 'moon', horizonSeconds: 60, note: '' },
    { tool: 'launch_missiles' },
    'wait',
  ]) {
    const parsed = parseToolCall(bad);
    assert.equal(parsed.valid, false, JSON.stringify(bad));
    assert.equal(parsed.call.tool, 'wait');
  }
});
