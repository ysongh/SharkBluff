// LLM mode of the Shark (PRP §6). Request shapes and response reading are
// tested offline against the providers' SDK types; the game integration runs
// the real server on PGlite with a FAKE Hedera gateway and a FAKE brain. No
// test here calls Anthropic or OpenAI: real-model behavior is unproven.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { SharkPlan } from '@shark-bluff/core';
import { ConfigError, parseGameConfig, parseLlmConfig, parseServerConfig } from '../src/config.ts';
import { SESSION_COOKIE } from '../src/security/session.ts';
import { assembleServer, type ServerParts } from '../src/server.ts';
import type { BrainDecision, RumorVerdict, SharkBrain } from '../src/shark/brain.ts';
import { AnthropicBrain, decisionRequest, readDecision, rumorCheckRequest } from '../src/shark/llm/anthropic.ts';
import { openAiDecisionRequest, readOpenAiDecision } from '../src/shark/llm/openai.ts';
import { TOOL_SPECS } from '../src/shark/llm/prompt.ts';
import { startTestDb, type TestDb } from './support/db.ts';
import { FakeChain } from './support/fakeChain.ts';

const TOOL_NAMES = ['plan', 'dump', 'buy', 'rumor', 'offer', 'wait'];

test('Claude request: strict tools, at most one call, low effort, cached system prompt, refusal fallback', () => {
  const req = decisionRequest('claude-opus-5-5', '{"priceHbar":"0.01"}');
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.max_tokens, 16000);
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.output_config, { effort: 'low' });
  assert.deepEqual(req.tool_choice, { type: 'auto', disable_parallel_tool_use: true }, 'Opus 5.5 rejects a forced tool_choice');
  assert.deepEqual(req.tools?.map((t) => ('name' in t ? t.name : null)), TOOL_NAMES);
  for (const tool of req.tools ?? []) {
    assert.ok('strict' in tool && tool.strict === true);
    const schema = (tool as unknown as { input_schema: { additionalProperties: unknown; required: string[]; properties: object } }).input_schema;
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort(), 'strict tools list every property as required');
  }
  const system = req.system as Array<{ cache_control?: unknown }>;
  assert.deepEqual(system[0]?.cache_control, { type: 'ephemeral' });
  assert.match(String(req.messages[0]?.content), /"priceHbar":"0\.01"/);
  assert.equal('fallbacks' in decisionRequest('claude-haiku-5-5', '{}'), false, 'Haiku has no server-side fallback');
  const check = rumorCheckRequest('claude-opus-5-5', 'A whale circles the pot.');
  assert.equal(check.output_config.effort, 'low');
  assert.equal(check.output_config.format.type, 'json_schema');
});

test('Claude response: one tool call becomes {tool, ...input}; refusals, truncation and text replies become no call', () => {
  const use = { type: 'tool_use', id: 'toolu_1', name: 'dump', input: { tokens: '120.5' } };
  assert.deepEqual(readDecision({ stop_reason: 'tool_use', content: [use] } as never).call, { tool: 'dump', tokens: '120.5' });
  assert.deepEqual(
    readDecision({ stop_reason: 'tool_use', content: [{ ...use, name: 'wait', input: { tool: 'dump', reason: 'x' } }] } as never).call,
    { tool: 'wait', reason: 'x' },
    'the block name wins over an input field called tool',
  );
  assert.equal(readDecision({ stop_reason: 'refusal', content: [] } as never).call, null);
  assert.equal(readDecision({ stop_reason: 'max_tokens', content: [use] } as never).call, null);
  assert.equal(readDecision({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'dump 100' }] } as never).call, null);
});

test('Claude provider: SDK errors become a reason, never an exception', async () => {
  const failing = { beta: { messages: { create: async () => { throw new Anthropic.APIConnectionTimeoutError(); }, parse: async () => { throw new Anthropic.APIConnectionTimeoutError(); } } } };
  const brain = new AnthropicBrain('claude-opus-5-5', { apiKey: null, timeoutMs: 1000, client: failing as unknown as Anthropic });
  assert.deepEqual(await brain.decide('{}'), { call: null, reason: 'the request timed out' });
  assert.deepEqual(await brain.checkRumor('x'), { fiction: false, reason: 'the request timed out' }, 'a failed check drops the rumor');
  const working = {
    beta: {
      messages: {
        create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'buy', input: { hbar: '2' } }] }),
        parse: async () => ({ stop_reason: 'end_turn', parsed_output: { fiction: true, reason: 'game fiction' } }),
      },
    },
  };
  const ok = new AnthropicBrain('claude-opus-5-5', { apiKey: null, timeoutMs: 1000, client: working as unknown as Anthropic });
  assert.deepEqual((await ok.decide('{}')).call, { tool: 'buy', hbar: '2' });
  assert.deepEqual(await ok.checkRumor('x'), { fiction: true, reason: 'game fiction' });
});

test('OpenAI request and response: the same strict tools, exactly one required call', () => {
  const req = openAiDecisionRequest('some-model', '{}');
  assert.equal(req.tool_choice, 'required');
  assert.equal(req.parallel_tool_calls, false);
  assert.deepEqual(req.tools?.map((t) => (t.type === 'function' ? t.function.name : null)), TOOL_NAMES);
  assert.ok(req.tools?.every((t) => t.type === 'function' && t.function.strict === true));
  const message = (tool_calls: unknown, refusal: string | null = null) => ({ choices: [{ message: { role: 'assistant', content: null, refusal, tool_calls } }] });
  const call = { id: 'c1', type: 'function', function: { name: 'offer', arguments: '{"player":"3","tokens":"5","priceHbarPerToken":"0.02","ttlSeconds":60}' } };
  assert.deepEqual(readOpenAiDecision(message([call]) as never).call, { tool: 'offer', player: '3', tokens: '5', priceHbarPerToken: '0.02', ttlSeconds: 60 });
  assert.equal(readOpenAiDecision(message([{ ...call, function: { name: 'dump', arguments: '{oops' } }]) as never).call, null);
  assert.equal(readOpenAiDecision(message(undefined, 'no') as never).call, null);
  assert.equal(TOOL_SPECS.length, 6);
});

test('LLM config: Claude Opus 5.5 by default; OpenAI needs a model and a key; scripted needs nothing', () => {
  assert.deepEqual(parseLlmConfig({}), { provider: 'anthropic', model: 'claude-opus-5-5', apiKey: null, timeoutMs: 15_000 });
  assert.equal(parseLlmConfig({ LLM_MODEL: 'claude-sonnet-5-5', LLM_TIMEOUT_SECONDS: '10' }).timeoutMs, 10_000);
  assert.throws(() => parseLlmConfig({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'k' }), ConfigError);
  assert.throws(() => parseLlmConfig({ LLM_PROVIDER: 'openai', LLM_MODEL: 'm' }), ConfigError);
  assert.throws(() => parseLlmConfig({ LLM_PROVIDER: 'mistral' }), ConfigError);
  const base = { DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres', DATABASE_SSL: 'disable' };
  assert.equal(parseServerConfig(base).llm, null);
  assert.equal(parseServerConfig({ ...base, SHARK_MODE: 'llm' }).llm?.model, 'claude-opus-5-5');
});

// ------------------------------------------------------------- integration

class FakeBrain implements SharkBrain {
  readonly provider = 'anthropic' as const;
  readonly model = 'fake-model';
  readonly decisions: BrainDecision[] = [];
  readonly verdicts: RumorVerdict[] = [];
  readonly seen: string[] = [];
  readonly checked: string[] = [];

  async decide(summaryJson: string): Promise<BrainDecision> {
    this.seen.push(summaryJson);
    return this.decisions.shift() ?? { call: { tool: 'wait', reason: 'nothing queued' }, reason: 'fake' };
  }

  async checkRumor(text: string): Promise<RumorVerdict> {
    this.checked.push(text);
    return this.verdicts.shift() ?? { fiction: false, reason: 'no verdict queued' };
  }
}

const ADMIN = 'admin-token-for-llm-tests-0123456';
let now = 1_800_000_000_000;
let db: TestDb;
let chain: FakeChain;
let server: ServerParts;
const brain = new FakeBrain();
const say = (call: Record<string, unknown>) => brain.decisions.push({ call, reason: 'fake' });

before(async () => {
  db = await startTestDb();
  chain = new FakeChain(() => now);
  server = await assembleServer({
    pool: db.pool,
    game: parseGameConfig({ SHARK_MODE: 'llm' }),
    chain,
    chainProblem: null,
    encryptionKey: randomBytes(32).toString('hex'),
    adminToken: ADMIN,
    publicBaseUrl: 'http://localhost:5173',
    production: false,
    trustProxy: false,
    joinLimits: { perIp: 100, global: 100, windowMs: 600_000 },
    ensParentName: null,
    brain,
    now: () => now,
    logLevel: 'silent',
  });
  for (const handle of ['alice', 'bob']) {
    const joined = await server.app.inject({ method: 'POST', url: '/api/join', payload: { handle, requestId: randomUUID() } });
    const cookie = /sb_session=([^;]+)/.exec(String(joined.headers['set-cookie']))?.[1];
    await server.app.inject({ method: 'POST', url: '/api/buy', payload: { hbar: '2' }, headers: { cookie: `${SESSION_COOKIE}=${cookie}` } });
  }
  await server.app.inject({ method: 'POST', url: '/api/admin/round/start', payload: { seconds: 600 }, headers: { authorization: `Bearer ${ADMIN}` } });
});

after(async () => {
  await server?.close();
  await db?.stop();
});

const actions = () => chain.messagesOf('shark_action').map((m) => m.json);

test('the LLM Shark plans and dumps through the same validated, clamped executor', async () => {
  assert.equal((await server.app.inject({ method: 'GET', url: '/api/state' })).json().shark.mode, 'llm');
  say({ tool: 'plan', intent: 'shakeout', horizonSeconds: 60, note: 'Elon is selling' });
  assert.equal((await server.shark.tick(now))?.tool, 'plan');
  const [commit] = chain.messagesOf('shark_plan_commit');
  assert.equal(commit?.payer, 'shark');
  const [stored] = await db.pool.query<{ reveal_json: SharkPlan }>('select reveal_json from sharkbluff.shark_plans').then((r) => r.rows);
  assert.equal(stored?.reveal_json.note, '', 'a model-written note that fails the rumor filter is blanked before the commit');

  const held = chain.tokens.get(chain.sharkId)!;
  now += 20_000;
  say({ tool: 'dump', tokens: '1000000' });
  assert.equal((await server.shark.tick(now))?.tool, 'dump');
  assert.equal(held - chain.tokens.get(chain.sharkId)!, held / 10n, 'clamped to 10% of its DIAM');
});

test('invalid output and provider failures become waits; the model’s own wait reasons stay off HCS', async () => {
  now += 20_000;
  say({ tool: 'dump', tokens: 'lots' });
  assert.equal((await server.shark.tick(now))?.tool, 'wait');
  assert.equal(actions().at(-1)?.reason, 'invalid tool call');

  now += 20_000;
  brain.decisions.push({ call: null, reason: 'the request timed out' });
  await server.shark.tick(now);
  assert.equal(actions().at(-1)?.reason, 'no decision: the request timed out');

  now += 20_000;
  say({ tool: 'wait', reason: 'shakeout running, buy back at 0.009 soon' });
  await server.shark.tick(now);
  assert.equal(actions().at(-1)?.reason, 'the Shark waits');
  assert.ok(!chain.messages.some((m) => JSON.stringify(m.json).includes('buy back at 0.009')), 'the plan did not leak');
});

test('rumors need the pattern filter and the LLM self-check; a failed check drops the rumor', async () => {
  now += 20_000;
  say({ tool: 'rumor', text: 'The reef is boiling: a whale just sank half the pot.' });
  brain.verdicts.push({ fiction: false, reason: 'unclear' });
  await server.shark.tick(now);
  assert.equal(chain.messagesOf('rumor').length, 0);
  assert.equal(actions().at(-1)?.reason, 'rumor dropped by the self-check');

  now += 20_000;
  say({ tool: 'rumor', text: 'The reef is boiling: a whale just sank half the pot.' });
  brain.verdicts.push({ fiction: true, reason: 'game fiction' });
  await server.shark.tick(now);
  assert.equal(chain.messagesOf('rumor')[0]?.json.text, '[in-game] The reef is boiling: a whale just sank half the pot.');

  const checks = brain.checked.length;
  now += 20_000;
  say({ tool: 'rumor', text: 'Bitcoin is crashing, sell DIAM now' });
  await server.shark.tick(now);
  assert.equal(brain.checked.length, checks, 'the pattern filter drops it before the model is asked');
});

test('a plan ends at its horizon; the model sees public facts and its own plan, never a secret', async () => {
  const withPlan = JSON.parse(brain.seen[1]!);
  assert.equal(withPlan.activePlan?.intent, 'shakeout', 'the tick after the commit sees its own plan');
  assert.equal(withPlan.activePlan?.secondsUntilReveal, 40);
  now += 61_000;
  say({ tool: 'dump', tokens: '10' });
  await server.shark.tick(now);
  assert.equal(JSON.parse(brain.seen.at(-1)!).activePlan, null);
  assert.equal(actions().at(-1)?.reason, 'no committed plan', 'a dump needs a running plan');

  const summary = JSON.parse(brain.seen.at(-1)!);
  assert.ok(summary.candidates.length >= 1);
  assert.ok(summary.candidates.every((c: Record<string, unknown>) => !('handle' in c)), 'no handles: rumors may not name players');
  const [round] = await db.pool.query(`select snapshot_reveal_json as s from sharkbluff.rounds where status = 'live'`).then((r) => r.rows);
  const salts = [round.s.salt, ...(await db.pool.query('select reveal_json->>\'salt\' as salt from sharkbluff.shark_plans')).rows.map((r) => r.salt)];
  for (const text of brain.seen) {
    for (const salt of salts) assert.ok(!text.includes(salt), 'a salt reached the model');
    for (const t of round.s.times) assert.ok(!text.includes(String(t)), 'a snapshot time reached the model');
  }
});
