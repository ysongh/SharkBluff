// Phase 2 integration tests: the real server (routes, services, repositories,
// migrations) on a real PostgreSQL engine (PGlite) with a FAKE Hedera gateway
// (support/fakeChain.ts). They prove the server's logic only, not Hedera or
// Supabase connectivity.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  bonusMillipoints,
  diamToUnits,
  parseUnits,
  verifyPlanReveal,
  verifySnapshotReveal,
  type GameState,
  type SharkPlan,
} from '@shark-bluff/core';
import { parseGameConfig } from '../src/config.ts';
import { SESSION_COOKIE } from '../src/security/session.ts';
import { assembleServer, type ServerParts } from '../src/server.ts';
import { startTestDb, type TestDb } from './support/db.ts';
import { FakeChain } from './support/fakeChain.ts';

const ADMIN = 'admin-token-for-phase2-tests-0123';
// CRASH_DROP_PCT is lowered so the scripted Shark's dumps (about 6% here) open a crash.
const GAME = parseGameConfig({ CRASH_DROP_PCT: '5' });
let now = 1_800_000_000_000;
const clock = () => now;
let db: TestDb;
let chain: FakeChain;
let server: ServerParts;
const bodies: string[] = [];

interface Res {
  status: number;
  json: any;
  cookie: string | null;
}

async function call(
  method: 'GET' | 'POST',
  url: string,
  opts: { body?: unknown; cookie?: string | null; headers?: Record<string, string> } = {},
): Promise<Res> {
  const res = await server.app.inject({
    method,
    url,
    ...(opts.body !== undefined ? { payload: opts.body as object } : {}),
    headers: { ...(opts.cookie ? { cookie: `${SESSION_COOKIE}=${opts.cookie}` } : {}), ...opts.headers },
  });
  bodies.push(res.body);
  const header = String(res.headers['set-cookie'] ?? '');
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, cookie: /sb_session=([^;]+)/.exec(header)?.[1] ?? null };
}

const admin = (url: string, body: object = {}) => call('POST', url, { body, headers: { authorization: `Bearer ${ADMIN}` } });
const state = async (cookie?: string | null): Promise<GameState> => (await call('GET', '/api/state', { cookie: cookie ?? null })).json;
const mp = (points: string) => parseUnits(points, 3);
async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.pool.query(sql, params)).rows as T[];
}

async function player(handle: string, buyHbar: string) {
  const joined = await call('POST', '/api/join', { body: { handle, requestId: randomUUID() } });
  assert.equal(joined.status, 200);
  const bought = await call('POST', '/api/buy', { body: { hbar: buyHbar }, cookie: joined.cookie });
  assert.equal(bought.status, 200);
  return { cookie: joined.cookie!, accountId: joined.json.player.accountId as string, id: joined.json.player.playerId as string };
}

before(async () => {
  db = await startTestDb();
  chain = new FakeChain(clock);
  server = await assembleServer({
    pool: db.pool,
    game: GAME,
    chain,
    chainProblem: null,
    encryptionKey: randomBytes(32).toString('hex'),
    adminToken: ADMIN,
    publicBaseUrl: 'http://localhost:5173',
    production: false,
    trustProxy: false,
    joinLimits: { perIp: 100, global: 100, windowMs: 600_000 },
    ensParentName: 'sharkbluff.eth',
    now: clock,
    logLevel: 'silent',
  });
  server.shark.rng = () => 0.5;
});

after(async () => {
  await server?.close();
  await db?.stop();
});

let alice: Awaited<ReturnType<typeof player>>;
let carol: Awaited<ReturnType<typeof player>>;
let bob: Awaited<ReturnType<typeof player>>;
let commit: string;
let secret: { roundId: string; times: number[]; salt: string };
let roundStart: number;

test('admin bots: custodial bot players labeled bot, funded like people, admin only', async () => {
  const res = await admin('/api/admin/bots', { count: 4 });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.bots.map((b: { handle: string }) => b.handle),
    ['bot-paper-1', 'bot-diamond-2', 'bot-swing-3', 'bot-herd-4'],
  );
  for (const bot of res.json.bots) {
    assert.equal(bot.status, 'ready');
    assert.equal(chain.hbar.get(bot.accountId), 2_000_000_000n);
  }
  const [row] = await q(`select count(*)::int as n from sharkbluff.players where kind = 'bot' and session_hash is null`);
  assert.equal(row.n, 4);
  assert.equal((await call('POST', '/api/admin/bots', { body: { count: 1 } })).status, 401);
  assert.equal((await admin('/api/admin/bots', { count: 0 })).status, 400);
});

test('round start: the Shark is topped up in one transfer; the snapshot commit goes to HCS', async () => {
  alice = await player('alice', '3');
  carol = await player('carol', '2');
  bob = await player('bob', '0.05'); // about 5 DIAM: below MIN_HOLD (10)

  const transfers = chain.calls.swap;
  roundStart = now;
  const res = await admin('/api/admin/round/start', { seconds: 600 });
  assert.equal(res.status, 200);
  assert.equal(chain.calls.swap, transfers + 1, 'one atomic transfer: OPERATOR HBAR + HOUSE DIAM');
  assert.equal(chain.tokens.get(chain.sharkId), 2_000_000n);
  assert.equal(chain.hbar.get(chain.sharkId), 20_000_000_000n);
  const [fund] = await q(`select token_units, tinybars from sharkbluff.ledger where kind = 'shark_fund'`);
  assert.deepEqual(fund, { token_units: 2_000_000n, tinybars: 20_000_000_000n });

  const [round] = await q(`select snapshot_commit, snapshot_reveal_json from sharkbluff.rounds where status = 'live'`);
  commit = round.snapshot_commit;
  secret = round.snapshot_reveal_json;
  assert.equal(verifySnapshotReveal(commit, secret), true);
  assert.equal(secret.times.length, 3);
  for (const t of secret.times) assert.ok(t >= roundStart + 30_000 && t <= roundStart + 570_000);
  const [start] = chain.messagesOf('round_start');
  assert.equal(start?.payer, 'house');
  assert.equal(start?.json.snapshotCommit, commit);
  assert.equal(start?.json.snapshotCount, 3);

  const s = await state(alice.cookie);
  assert.deepEqual(s.events.snapshot, { commitPrefix: commit.slice(0, 10), total: 3, fired: 0, revealed: false });
  assert.equal(s.events.topicId, chain.topicId);
  assert.equal(s.shark?.diam, '20000');
  assert.equal(s.shark?.hbar, '200');
  assert.equal(s.shark?.pnlHbar, '0');
  const [hcsLedger] = await q(`select count(*)::int as n from sharkbluff.ledger where kind = 'hcs_message'`);
  assert.ok(hcsLedger.n >= 1, 'HCS messages are in the ledger too');
});

test('the Shark commits its plan to HCS before dumping; dumps are taxed and capped at 10% per tick; a crash opens', async () => {
  const first = await server.shark.tick(now);
  assert.equal(first?.tool, 'plan');
  const [planCommit] = chain.messagesOf('shark_plan_commit');
  assert.equal(planCommit?.payer, 'shark');
  const [plan] = await q('select commit_hash, revealed_ms from sharkbluff.shark_plans');
  assert.equal(plan.commit_hash, planCommit?.json.commit);
  assert.equal(plan.revealed_ms, null);

  const held = chain.tokens.get(chain.sharkId)!;
  const pot = chain.tokens.get(chain.potId)!;
  const desk = chain.tokens.get(chain.deskId)!;
  now += 20_000;
  assert.equal((await server.shark.tick(now))?.tool, 'dump');
  const sold = held - chain.tokens.get(chain.sharkId)!;
  assert.equal(sold, held / 10n, 'at most 10% of its tokens per tick');
  assert.equal(chain.tokens.get(chain.potId)! - pot, sold / 5n, 'taxed 20% to POT like anyone');
  assert.equal(chain.tokens.get(chain.deskId)! - desk, sold - sold / 5n, 'the DIAM goes to the sell desk, net of tax');
  const dump = chain.messagesOf('shark_action').find((m) => m.json.tool === 'dump')!;
  assert.ok(chain.order.indexOf(planCommit!.txId) < chain.order.indexOf(String(dump.json.txId)), 'commit landed before the dump');
  const [ledger] = await q(`select fee_units, player_id from sharkbluff.ledger where kind = 'shark_dump'`);
  assert.deepEqual(ledger, { fee_units: sold / 5n, player_id: null });

  let last = null;
  for (let i = 0; i < 6 && last?.tool !== 'rumor'; i += 1) {
    now += 20_000;
    last = await server.shark.tick(now);
    await server.crashes.settled();
  }
  assert.equal(last?.tool, 'rumor');
  const [rumor] = chain.messagesOf('rumor');
  assert.match(String(rumor?.json.text), /^\[in-game\] /);
  assert.equal(chain.messagesOf('crash_start').length, 1);
  assert.ok((await state()).events.crash, 'a crash window is open');

  // The plan's horizon (90 s) has passed: its reveal is on HCS and matches the commit.
  const [reveal] = chain.messagesOf('shark_plan_reveal');
  assert.ok(reveal, 'plan revealed');
  assert.equal(verifyPlanReveal(String(reveal!.json.commit), reveal!.json.plan as SharkPlan), true);
});

test('crash close: holders who sent nothing get the survivor bonus; sellers and small holders do not', async () => {
  assert.equal((await call('POST', '/api/sell', { body: { tokens: '5' }, cookie: carol.cookie })).status, 200);
  const crash = server.crashes.open!;
  now = Number(crash.closes_at_ms);
  const before = { alice: await state(alice.cookie), carol: await state(carol.cookie), bob: await state(bob.cookie) };
  await server.crashes.tick(now);
  await server.crashes.settled();
  const afterAlice = await state(alice.cookie);
  const bonus = bonusMillipoints(diamToUnits(afterAlice.me!.balance.diam), 30_000);
  assert.equal(mp(afterAlice.me!.points) - mp(before.alice.me!.points), bonus);
  assert.equal((await state(carol.cookie)).me!.points, before.carol.me!.points, 'carol sold during the window');
  assert.equal((await state(bob.cookie)).me!.points, before.bob.me!.points, 'bob held less than MIN_HOLD');
  const [end] = chain.messagesOf('crash_end');
  assert.equal(end?.json.survivors, 1);
  const [streak] = await q('select crashes_survived from sharkbluff.streaks where player_id = $1', [alice.id]);
  assert.equal(streak.crashes_survived, 1);
  assert.equal((await state()).events.crash, null);
});

test('offers: the top-streak player gets one; accepting is one atomic, taxed transfer that forfeits points', async () => {
  assert.equal((await server.shark.tick(now))?.tool, 'offer');
  const me = (await state(alice.cookie)).me!;
  assert.equal(me.offers.length, 1);
  const offer = me.offers[0]!;
  assert.ok(Number(offer.priceHbar) > Number((await state()).market.priceHbar), 'priced above market');
  assert.equal(diamToUnits(offer.taxDiam), diamToUnits(offer.diam) / 5n);

  const units = diamToUnits(offer.diam);
  const before = { alice: chain.tokens.get(alice.accountId)!, shark: chain.tokens.get(chain.sharkId)!, pot: chain.tokens.get(chain.potId)!, hbar: chain.hbar.get(alice.accountId)! };
  const accepted = await call('POST', `/api/offers/${offer.id}/accept`, { cookie: alice.cookie });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.json.kind, 'offer_accept');
  assert.ok(mp(accepted.json.pointsLost) > 0n);
  assert.equal(chain.tokens.get(alice.accountId), before.alice - units);
  assert.equal(chain.tokens.get(chain.sharkId), before.shark + units - units / 5n);
  assert.equal(chain.tokens.get(chain.potId), before.pot + units / 5n);
  assert.equal(chain.hbar.get(alice.accountId)! - before.hbar, parseUnits(offer.totalHbar, 8));
  assert.equal((await state(alice.cookie)).me!.points, '0', 'FORFEIT_MODE=all');
  const [row] = await q(`select status, tx_id from sharkbluff.offers where id = $1`, [offer.id]);
  assert.equal(row.status, 'accepted');
  assert.equal(row.tx_id, accepted.json.txId);
  assert.equal((await call('POST', `/api/offers/${offer.id}/accept`, { cookie: alice.cookie })).status, 409);
  assert.equal((await call('POST', `/api/offers/${offer.id}/accept`, { cookie: carol.cookie })).status, 404);
  const trades = (await state()).trades;
  assert.equal(trades[0]?.kind, 'offer');
  assert.ok(trades.some((t) => t.handle === 'Shark' && t.kind === 'sell' && t.playerId === null));
});

test('offers: decline, the 3-per-player limit, and expiry', async () => {
  now += 20_000;
  assert.equal((await server.shark.tick(now))?.tool, 'offer');
  const carolOffers = (await state(carol.cookie)).me!.offers;
  assert.equal(carolOffers.length, 1, 'the second offer went to carol');
  assert.equal((await call('POST', `/api/offers/${carolOffers[0]!.id}/decline`, { cookie: carol.cookie })).status, 200);
  assert.equal((await state(carol.cookie)).me!.offers.length, 0);

  const offer = { tool: 'offer', player: carol.id, tokens: '1', priceHbarPerToken: '0.02', ttlSeconds: 30 };
  for (let i = 0; i < 3; i += 1) await server.shark.runTool(offer, now);
  const [count] = await q(`select count(*)::int as n from sharkbluff.offers where player_id = $1`, [carol.id]);
  assert.equal(count.n, 3, 'at most 3 offers per player per round');
  assert.ok(chain.messagesOf('shark_action').some((m) => m.json.tool === 'wait' && /offer limit/.test(String(m.json.reason))));

  now += 31_000;
  await server.shark.tick(now);
  const open = await q(`select count(*)::int as n from sharkbluff.offers where status = 'open'`);
  assert.equal(open[0].n, 0, 'expired offers are closed');
});

test('invalid tool calls are logged as waits, and the Shark buys back after the horizon', async () => {
  assert.equal((await server.shark.runTool({ tool: 'dump', tokens: 'lots' }, now))?.tool, 'wait');
  assert.equal((await server.shark.runTool({ tool: 'rumor', text: 'Elon is selling DIAM' }, now))?.tool, 'rumor');
  assert.ok(chain.messagesOf('shark_action').some((m) => /rumor dropped by the filter/.test(String(m.json.reason))));
  assert.equal(chain.messagesOf('rumor').length, 1, 'the real-world rumor was not posted');
  let bought = false;
  for (let i = 0; i < 4 && !bought; i += 1) {
    now += 20_000;
    bought = (await server.shark.tick(now))?.tool === 'buy';
  }
  assert.ok(bought, 'buy-back after the horizon');
  const [buy] = await q(`select count(*)::int as n from sharkbluff.ledger where kind = 'shark_buy'`);
  assert.ok(buy.n >= 1);
});

test('snapshots: each committed time pays holders of >= MIN_HOLD once and is logged on HCS', async () => {
  now = Math.max(now, secret.times[0]!);
  const due = secret.times.filter((t) => t <= now).length;
  const before = { alice: await state(alice.cookie), bob: await state(bob.cookie) };
  await server.snapshots.tick(now);
  const afterAlice = await state(alice.cookie);
  const bonus = bonusMillipoints(diamToUnits(afterAlice.me!.balance.diam), 30_000) * BigInt(due);
  assert.equal(mp(afterAlice.me!.points) - mp(before.alice.me!.points), bonus);
  assert.equal((await state(bob.cookie)).me!.points, before.bob.me!.points);
  const hits = chain.messagesOf('snapshot_hit');
  assert.equal(hits.length, due);
  assert.equal(hits[0]?.json.holders, 2, 'alice and carol');
  assert.equal(afterAlice.events.snapshot?.fired, due);
  await server.snapshots.tick(now);
  assert.equal(chain.messagesOf('snapshot_hit').length, due, 'each snapshot fires once');
});

test('round end: the snapshot reveal recomputes to the commit; the Shark result is recorded', async () => {
  const shark = (await state()).shark!;
  assert.ok(shark.feed.some((e) => e.kind === 'dump' && e.txUrl?.includes('hashscan.io/testnet/transaction/')));
  assert.ok(shark.feed.some((e) => e.kind === 'rumor'));
  assert.equal(shark.feed.some((e) => e.kind === 'wait'), false, 'waits are on HCS but not in the feed');

  const res = await admin('/api/admin/round/end');
  assert.equal(res.status, 200);
  const [reveal] = chain.messagesOf('snapshot_reveal');
  assert.equal(reveal?.json.commit, commit);
  assert.equal(
    verifySnapshotReveal(commit, { roundId: String(reveal!.json.roundId), times: reveal!.json.times as number[], salt: String(reveal!.json.salt) }),
    true,
  );
  assert.equal((await state()).events.snapshot?.revealed, true);
  const [result] = await q('select end_pnl_tinybars, beat_crowd from sharkbluff.shark_rounds');
  assert.equal(typeof result.end_pnl_tinybars, 'bigint');
  assert.equal(result.beat_crowd, result.end_pnl_tinybars > 0n);
});

test('a second round tops the Shark up only by what it is missing; bots trade through the normal path', async () => {
  const units = chain.tokens.get(chain.sharkId)!;
  const tinybars = chain.hbar.get(chain.sharkId)!;
  // Phase 3 (PRP §4.9): the next round starts only once round 1's cash-out window has closed and the exit tax is back.
  now += GAME.cashoutSeconds * 1000 + 5_000;
  await server.clock.tick(now);
  assert.equal((await admin('/api/admin/round/start', { seconds: 600 })).status, 200);
  const fundings = await q(`select token_units, tinybars from sharkbluff.ledger where kind = 'shark_fund' order by id`);
  assert.equal(fundings.length, 2);
  assert.deepEqual(fundings[1], {
    token_units: units < 2_000_000n ? 2_000_000n - units : 0n,
    tinybars: tinybars < 20_000_000_000n ? 20_000_000_000n - tinybars : 0n,
  });

  const traded = await server.bots.tick(() => 0.1);
  assert.ok(traded >= 3, `bots traded ${traded} times`);
  const s = await state();
  assert.ok(s.leaderboard.some((r) => r.kind === 'bot'));
});

test('recovery settles an unknown Shark dump and an unknown HCS message exactly once', async () => {
  await server.shark.runTool({ tool: 'plan', intent: 'shakeout', horizonSeconds: 60, note: 'recovery test' }, now);
  const held = server.deps.shark.units;
  chain.plan.push({ throw: 'after' });
  assert.equal((await server.shark.runTool({ tool: 'dump', tokens: '100' }, now))?.tool, 'dump');
  assert.equal(server.deps.shark.units, held, 'not applied before it is confirmed');
  chain.hcsPlan.push({ throw: 'after' });
  await server.shark.runTool({ tool: 'wait', reason: 'unknown outcome test' }, now);

  now += 16_000;
  assert.equal(await server.recovery.runOnce(), 2);
  assert.equal(server.deps.shark.units, held - 10_000n);
  assert.equal(await server.recovery.runOnce(), 0);
  const [dumps] = await q(`select count(*)::int as n from sharkbluff.ledger where kind = 'shark_dump'`);
  const recovered = await q(`select seq from sharkbluff.hcs where json->>'reason' = 'unknown outcome test'`);
  assert.equal(recovered.length, 1);
  assert.notEqual(recovered[0].seq, null);
  assert.ok(dumps.n >= 2);
});

test('no response exposes the snapshot secret, plan salts, keys or session hashes', async () => {
  const plans = await q<{ reveal_json: SharkPlan }>('select reveal_json from sharkbluff.shark_plans');
  // Times become public as snapshots fire (and serverTimeMs reaches them); the salts never are served.
  const forbidden = [secret.salt, ...plans.map((p) => p.reveal_json.salt)];
  assert.ok(forbidden.length >= 3);
  for (const body of bodies) {
    assert.doesNotMatch(body, /"(enc_?key|encKey|session_?hash|sessionHash|privateKey|reveal_json|salt)"/);
    for (const value of forbidden) assert.ok(!body.includes(value), 'a secret value appeared in a response');
  }
});
