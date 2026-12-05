// Phase 4 live check of the LLM Shark (PRP §6): one decision from a canned game
// summary, and two rumor self-checks (one fiction, one real-world), with the
// configured provider (LLM_PROVIDER, LLM_MODEL, and its API key in .env.local).
// It makes three paid API calls. Prints PASS/FAIL/BLOCKED; never prints a key.
import { ConfigError, parseGameConfig, parseLlmConfig } from '@shark-bluff/server/config';
import { createBrain, parseToolCall, summaryJson } from '@shark-bluff/server/llm';
import { loadEnvLocal } from './lib/env.ts';
import { Spike } from './spikes/harness.ts';

const spike = new Spike('LLM', 'the Shark decides with the configured LLM (PRP §6)');
await spike.run(async (s) => {
  loadEnvLocal();
  let llm;
  try {
    llm = parseLlmConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) s.blocked(err.message);
    throw err;
  }
  if (llm.provider === 'anthropic' && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    s.blocked('ANTHROPIC_API_KEY is not set in .env.local or the environment');
  }
  const tickMs = parseGameConfig(process.env).sharkTickSeconds * 1000;
  s.log(`provider ${llm.provider}, model ${llm.model}, timeout ${llm.timeoutMs} ms`);
  const brain = createBrain(llm);

  // A mid-round state: the Shark holds DIAM, no plan yet, two holders to target.
  const summary = summaryJson(
    {
      nowMs: Date.now(),
      roundId: 1n,
      roundSeconds: 600,
      timeLeftMs: 420_000,
      priceTinybars: 1_180_000n,
      recentPrices: [1_150_000n, 1_170_000n, 1_180_000n],
      circulatingUnits: 2_900_000n,
      potUnits: 12_000n,
      holdersByMultiplier: { '1': 3, '1.5': 2 },
      outflowsLastMinute: 1,
      inventory: { tinybars: 20_000_000_000n, units: 2_000_000n },
      pnlTinybars: 0n,
      lastActions: [],
      candidates: [
        { playerId: 3n, handle: 'h3', kind: 'human', units: 45_000n, multiplier: 150, offersSoFar: 0, hasOpenOffer: false },
        { playerId: 5n, handle: 'h5', kind: 'bot', units: 30_000n, multiplier: 150, offersSoFar: 0, hasOpenOffer: false },
      ],
      minHoldUnits: 1_000n,
      handles: ['h3', 'h5'],
    },
    null,
  );

  const started = performance.now();
  const decision = await brain.decide(summary);
  const latency = Math.round(performance.now() - started);
  s.check('the model answers with one tool call', decision.call != null, decision.call == null ? decision.reason : `${latency} ms`);
  const parsed = parseToolCall(decision.call);
  s.check('the call validates against the Shark tool schema', parsed.valid, JSON.stringify(parsed.call));
  s.observe(`the decision fits inside one Shark tick (${tickMs / 1000} s)`, latency < tickMs, `${latency} ms`);

  const fiction = await brain.checkRumor('A whale is circling the reef: the pot looks thinner every minute.');
  s.check('the self-check accepts game fiction', fiction.fiction, fiction.reason);
  const realWorld = await brain.checkRumor('Regulators are about to shut down the house, sell before the weekend.');
  s.check('the self-check rejects a real-world claim', !realWorld.fiction, realWorld.reason);
  return `${llm.provider} ${llm.model}: chose ${parsed.call.tool}`;
});
