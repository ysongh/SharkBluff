// Phase 3 integration tests: the real server (routes, services, repositories,
// migrations) on a real PostgreSQL engine (PGlite) with a FAKE Hedera gateway
// (support/fakeChain.ts). They prove the server's logic only, not Hedera or
// Supabase connectivity: testnet behavior is for the spikes and `pnpm e2e`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  parseUnits,
  payoutHash,
  payoutLinesMatchSplit,
  splitPot,
  verifyPlanReveal,
  verifySnapshotReveal,
  type GameState,
  type PayoutLine,
  type VerifyResponse,
} from '@shark-bluff/core';
import { parseGameConfig } from '../src/config.ts';
import { UNLOCK_GRACE_MS } from '../src/game/locks.ts';
import { SETTLE_MARGIN_MS } from '../src/game/reconcile.ts';
import { SESSION_COOKIE } from '../src/security/session.ts';
import { assembleServer, type ServerParts } from '../src/server.ts';
import { startTestDb, type TestDb } from './support/db.ts';
import { FakeChain } from './support/fakeChain.ts';

const ADMIN = 'admin-token-for-phase3-tests-0123';
// Two recipients per payout transfer, so a round with four players needs two batches.
const GAME = parseGameConfig({ PAYOUT_BATCH_SIZE: '2' });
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
const lock = (who: { cookie: string }, tier: string) => call('POST', '/api/lock', { body: { tier }, cookie: who.cookie });
const sell = (who: { cookie: string }, tokens: string) => call('POST', '/api/sell', { body: { tokens }, cookie: who.cookie });
const mp = (points: string) => parseUnits(points, 3);
const units = (diam: string) => parseUnits(diam, 2);
async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.pool.query(sql, params)).rows as T[];
}

interface Player {
  cookie: string;
  accountId: string;
  id: string;
}

async function player(handle: string, buyHbar: string): Promise<Player> {
  const joined = await call('POST', '/api/join', { body: { handle, requestId: randomUUID() } });
  assert.equal(joined.status, 200);
  const bought = await call('POST', '/api/buy', { body: { hbar: buyHbar }, cookie: joined.cookie });
  assert.equal(bought.status, 200);
  return { cookie: joined.cookie!, accountId: joined.json.player.accountId, id: joined.json.player.playerId };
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

let alice: Player;
let bob: Player;
let carol: Player;
let dave: Player;
let t0: number;
let aliceLock: any;

test('locks: a freeze on Hedera, a scheduled unfreeze at the lock end, and the lock on HCS', async () => {
  alice = await player('alice', '3');
  bob = await player('bob', '2');
  carol = await player('carol', '0.05'); // about 5 DIAM: below MIN_HOLD (10)
  dave = await player('dave', '1');
  assert.equal((await lock(alice, 'S')).json.error, 'no_round', 'locks need a live round');

  t0 = now;
  assert.equal((await admin('/api/admin/round/start', { seconds: 600 })).status, 200);
  const rules = (await state()).rules;
  assert.deepEqual(
    rules.lockTiers.map((t) => [t.tier, t.durationMs, t.multiplier]),
    [
      ['S', 30_000, '1.5'],
      ['M', 90_000, '2'],
      ['L', 180_000, '3'],
    ],
  );
  assert.equal(rules.cashoutSeconds, 120);
  assert.equal((await lock(carol, 'S')).json.error, 'too_small');
  assert.equal((await lock(alice, 'XL')).status, 400);

  now = t0 + 1_000;
  const transfers = chain.calls.swap;
  const res = await lock(alice, 'S');
  assert.equal(res.status, 200);
  aliceLock = res.json;
  assert.equal(aliceLock.tier, 'S');
  assert.equal(aliceLock.untilMs, String(t0 + 31_000));
  assert.equal(aliceLock.multiplier, '1.5');
  assert.equal(aliceLock.unlockMode, 'scheduled');
  assert.match(aliceLock.scheduleUrl, /^https:\/\/hashscan\.io\/testnet\/schedule\/0\.0\.\d+$/);
  assert.match(aliceLock.freezeTxId, /^0\.0\.9001@/, 'HOUSE (freeze key) pays for the freeze');
  assert.equal(aliceLock.unfreezeTxId.endsWith('?scheduled'), true);
  assert.ok(chain.frozen.has(alice.accountId));
  assert.equal(chain.schedules.get(aliceLock.scheduleId)?.atMs, t0 + 31_000, 'the network runs the unfreeze at the lock end');
  assert.equal(chain.calls.swap, transfers, 'a lock moves no DIAM');

  const [ledgerLock] = await q(`select tx_id from sharkbluff.ledger where kind = 'lock' and player_id = $1`, [alice.id]);
  assert.equal(ledgerLock.tx_id, aliceLock.freezeTxId);
  const [ledgerSchedule] = await q(`select json from sharkbluff.ledger where kind = 'unlock_schedule' and player_id = $1`, [alice.id]);
  assert.equal(ledgerSchedule.json.scheduleId, aliceLock.scheduleId);
  const [hcsLock] = chain.messagesOf('lock');
  assert.equal(hcsLock?.payer, 'house');
  assert.equal(hcsLock?.json.scheduleId, aliceLock.scheduleId, 'PRP §5: lock includes the schedule ID');
  assert.equal(hcsLock?.json.player, 'alice');

  const me = (await state(alice.cookie)).me!;
  assert.equal(me.locked?.frozen, true);
  assert.equal(me.locked?.scheduleId, aliceLock.scheduleId);
  assert.equal(me.streak.multiplier, '1.5', 'streak 1.0 x lock 1.5');
  assert.equal((await sell(alice, '1')).json.error, 'locked');
  assert.equal((await call('POST', '/api/buy', { body: { hbar: '1' }, cookie: alice.cookie })).json.error, 'locked');
  assert.equal((await lock(alice, 'M')).json.error, 'locked');
  assert.equal(chain.calls.swap, transfers, 'nothing was signed for a locked account');
});

test('the lock multiplier counts from the freeze to the lock end; the scheduled unfreeze is confirmed', async () => {
  const held = units((await state(alice.cookie)).me!.balance.diam);
  now = t0 + 32_000;
  // [t0, t0+1s) at 1.0, [t0+1s, t0+31s) at 1.5 (locked), [t0+31s, t0+32s) at 1.0: mp = units × mult × ms / 10^4.
  const expected = (held * 100n * 1_000n) / 10_000n + (held * (150n * 30_000n + 100n * 1_000n)) / 10_000n;
  assert.equal(mp((await state(alice.cookie)).me!.points), expected, 'the lock period keeps its multiplier after it ends');
  assert.equal((await sell(alice, '1')).json.error, 'unlocking', 'frozen until the unfreeze is confirmed');

  await server.locks.tick(now);
  assert.equal(chain.frozen.has(alice.accountId), false, 'the network ran the scheduled unfreeze');
  const [unlock] = await q(`select tx_id, json from sharkbluff.ledger where kind = 'unlock' and player_id = $1`, [alice.id]);
  assert.equal(unlock.tx_id, aliceLock.unfreezeTxId);
  assert.equal(unlock.json.mode, 'scheduled');
  const [hcsUnlock] = chain.messagesOf('unlock');
  assert.equal(hcsUnlock?.json.mode, 'scheduled');
  assert.equal(hcsUnlock?.json.txId, aliceLock.unfreezeTxId);
  assert.equal((await state(alice.cookie)).me!.locked, null);
  assert.equal((await sell(alice, '1')).status, 200, 'trading works again');
});

test('fallbacks: no schedule, or a schedule that never runs, and the server unfreezes at the lock end', async () => {
  // dave: the ScheduleCreate is rejected, so the server unfreezes at the lock end.
  now = t0 + 33_000;
  chain.opsPlan.push('ok', { fail: 'SCHEDULED_TRANSACTION_NOT_IN_WHITELIST' });
  const daveLock = await lock(dave, 'S');
  assert.equal(daveLock.status, 200);
  assert.equal(daveLock.json.unlockMode, 'timer');
  assert.equal(daveLock.json.scheduleId, null);
  assert.equal(chain.messagesOf('lock').at(-1)?.json.unlock, 'timer');

  // bob: the schedule exists but the network never runs it.
  chain.schedulesRun = false;
  const bobLock = await lock(bob, 'S');
  assert.equal(bobLock.json.unlockMode, 'scheduled');
  const bobUntil = Number(bobLock.json.untilMs);

  now = bobUntil + 1_000;
  const unfreezes = chain.calls.unfreeze;
  await server.locks.tick(now);
  assert.equal(chain.frozen.has(dave.accountId), false, 'no schedule: unfrozen at the lock end');
  assert.ok(chain.frozen.has(bob.accountId), 'bob gets UNLOCK_GRACE for his schedule');
  assert.equal(chain.calls.unfreeze, unfreezes + 1);

  now = bobUntil + UNLOCK_GRACE_MS + 1_000;
  await server.locks.tick(now);
  assert.equal(chain.frozen.has(bob.accountId), false, 'the schedule did not run: the server unfroze bob');
  assert.equal(chain.calls.unfreeze, unfreezes + 2);
  const timers = await q(`select player_id, tx_id from sharkbluff.ledger where kind = 'unlock' and json->>'mode' = 'timer' order by id`);
  assert.deepEqual(timers.map((r) => String(r.player_id)), [dave.id, bob.id]);
  const posted = chain.messagesOf('unlock').filter((m) => m.json.mode === 'timer');
  assert.deepEqual(posted.map((m) => m.json.txId), timers.map((r) => r.tx_id), 'PRP §4.5: unlock goes to HCS with the transaction ID');
  chain.schedulesRun = true;
});

test('tips: when a planned action runs, only loyal holders (streak >= 2.0x) see the Shark’s intent', async () => {
  now = t0 + 200_000; // bob, carol and dave have held since the round start; alice sold at t0 + 32 s
  assert.equal((await server.shark.runTool({ tool: 'plan', intent: 'shakeout', horizonSeconds: 90, note: 'tip test' }, now))?.tool, 'plan');
  assert.equal((await state(bob.cookie)).me!.tip, null, 'no tip before an action runs');
  assert.equal((await server.shark.runTool({ tool: 'dump', tokens: '100' }, now))?.tool, 'dump');

  for (const loyal of [bob, carol, dave]) {
    const tip = (await state(loyal.cookie)).me!.tip;
    assert.equal(tip?.text, 'Shark shakeout — it plans to buy back within ~90s');
    assert.equal(tip?.intent, 'shakeout');
  }
  const aliceState = await state(alice.cookie);
  assert.equal(aliceState.me!.streak.multiplier, '1.5');
  assert.equal(aliceState.me!.tip, null, 'not loyal yet: no tip');
  assert.ok(!JSON.stringify(aliceState).includes('buy back within'), 'the tip is in no shared section');
  assert.ok(!JSON.stringify(await state()).includes('buy back within'));

  now = t0 + 291_000; // past the plan's horizon: the plan is public now, so the tip goes away
  assert.equal((await state(bob.cookie)).me!.tip, null);
});

let potBefore: bigint;
let finalPoints: Map<string, bigint>;
let round1: { cashoutEnds: number };

test('round end: final points, a pro-rata POT payout in batches, round_end on HCS, then the exit tax is waived', async () => {
  now = t0 + 300_000;
  finalPoints = new Map();
  for (const p of [alice, bob, carol, dave]) finalPoints.set(p.id, mp((await state(p.cookie)).me!.points));
  potBefore = chain.tokens.get(chain.potId)!;
  assert.ok(potBefore > 0n, 'the pot holds the exit tax of the round');
  const balances = new Map([alice, bob, carol, dave].map((p) => [p.id, chain.tokens.get(p.accountId)!]));
  const transfers = chain.calls.swap;

  const res = await admin('/api/admin/round/end');
  assert.equal(res.status, 200);
  assert.equal(res.json.round.status, 'cashout');
  assert.equal(res.json.round.endMs, String(now), 'ended early: accrual stops now');

  const rows = await q(`select player_id, points, units, batch, status, tx_id from sharkbluff.payouts order by player_id`);
  assert.deepEqual(
    rows.map((r) => [String(r.player_id), r.points]),
    [alice, bob, carol, dave].map((p) => [p.id, finalPoints.get(p.id)]),
    'final points are the points at the round end',
  );
  const split = splitPot(potBefore, rows.map((r) => ({ playerId: String(r.player_id), points: r.points })));
  assert.deepEqual(rows.map((r) => r.units), split.map((a) => a.units));
  assert.equal(rows.reduce((sum, r) => sum + r.units, 0n), potBefore, 'the whole pot is paid out');
  assert.deepEqual(rows.map((r) => r.batch), [0, 0, 1, 1]);
  assert.equal(chain.calls.swap, transfers + 2, 'one POT transfer per batch of two');
  assert.ok(rows.every((r) => r.status === 'paid' && r.tx_id?.startsWith('0.0.9002@')), 'POT sends and pays for payouts');
  assert.equal(chain.tokens.get(chain.potId), 0n);
  for (const r of rows) {
    const p = [alice, bob, carol, dave].find((x) => x.id === String(r.player_id))!;
    assert.equal(chain.tokens.get(p.accountId), balances.get(p.id)! + r.units, 'untaxed: POT is the fee collector');
  }

  const parts = chain.messagesOf('round_payouts');
  const lines = parts.flatMap((m) => m.json.lines as PayoutLine[]);
  assert.deepEqual(lines, rows.map((r) => [String(r.player_id), [alice, bob, carol, dave].find((x) => x.id === String(r.player_id))!.accountId, String(r.points), String(r.units)]));
  const [end] = chain.messagesOf('round_end');
  assert.equal(end?.json.payoutHash, payoutHash({ roundId: '1', potUnits: potBefore, lines }));
  assert.equal(end?.json.potUnits, String(potBefore));
  assert.equal(end?.json.parts, parts.length);
  assert.equal(typeof end?.json.sharkPnlHbar, 'string');
  assert.equal(payoutLinesMatchSplit(potBefore, lines), true);
  assert.ok(chain.order.indexOf(end!.txId) > chain.order.indexOf(String(rows[3].tx_id)), 'round_end after the payouts');

  assert.equal(chain.feeOn, false, 'the exit tax is cleared on Hedera');
  const s = await state(bob.cookie);
  assert.equal(s.market.taxWaived, true);
  assert.equal(s.round?.status, 'cashout');
  round1 = { cashoutEnds: Number(s.round?.cashoutEndsMs) };
  assert.equal(round1.cashoutEnds, now + 120_000);
  assert.equal(s.round?.result?.payoutHash, end?.json.payoutHash);
  assert.equal(s.round?.result?.potDiam, String(Number(potBefore) / 100));
  assert.equal(s.round?.result?.paid, 4);
  assert.equal(s.me!.payout?.status, 'paid');
  assert.equal(units(s.me!.payout!.diam), rows.find((r) => String(r.player_id) === bob.id).units);
  const [waive] = await q(`select tx_id from sharkbluff.ledger where kind = 'fee_waive'`);
  assert.ok(chain.order.indexOf(waive.tx_id) > chain.order.indexOf(end!.txId), 'the window opens after the payouts');
});

test('cash-out window: sells are tax-free and keep final points; buys, locks and a new round wait', async () => {
  now += 10_000;
  const pot = chain.tokens.get(chain.potId)!;
  const preview = await call('POST', '/api/sell', { body: { tokens: '5', dryRun: true }, cookie: bob.cookie });
  assert.equal(preview.json.warning, 'Sell now and lose 0 pts and pay 0 DIAM tax to the pot.');
  const sold = await sell(bob, '5');
  assert.equal(sold.status, 200);
  assert.equal(sold.json.taxDiam, '0');
  assert.equal(sold.json.pointsLost, '0');
  assert.equal(chain.tokens.get(chain.potId), pot, 'no tax to the pot');
  const [row] = await q(`select points from sharkbluff.payouts where player_id = $1`, [bob.id]);
  assert.equal(row.points, finalPoints.get(bob.id), 'final points are final');

  assert.equal((await call('POST', '/api/buy', { body: { hbar: '1' }, cookie: bob.cookie })).json.error, 'cashout');
  assert.equal((await lock(bob, 'S')).json.error, 'no_round');
  assert.equal((await admin('/api/admin/round/start', { seconds: 600 })).json.error, 'cashout_open');
  assert.equal(await server.shark.tick(now), null, 'the Shark sits out the window');
  assert.equal(await server.bots.tick(() => 0.1), 0);
});

test('the window closes: the 20% exit tax is restored and the next round can start', async () => {
  now = round1.cashoutEnds - 1;
  await server.clock.tick(now);
  assert.equal(chain.feeOn, false, 'still open until its end');
  now = round1.cashoutEnds + 1;
  await server.clock.tick(now);
  assert.equal(chain.feeOn, true);
  const s = await state();
  assert.equal(s.round?.status, 'ended');
  assert.equal(s.market.taxWaived, false);
  assert.equal(s.round?.cashoutEndsMs, null);
  const [restore] = await q(`select count(*)::int as n from sharkbluff.ledger where kind = 'fee_restore'`);
  assert.equal(restore.n, 1);
  assert.equal((await call('POST', '/api/sell', { body: { tokens: '1', dryRun: true }, cookie: bob.cookie })).json.taxDiam, '0.2');
  assert.equal((await sell(bob, '5')).json.taxDiam, '1', 'taxed again');
  assert.equal((await admin('/api/admin/round/start', { seconds: 600 })).status, 200);
});

test('Verify API: every commitment of round 1 recomputes; round 2 secrets are not served before their reveal', async () => {
  const res = await call('GET', '/api/rounds/1/verify');
  assert.equal(res.status, 200);
  const v = res.json as VerifyResponse;
  assert.equal(v.round.status, 'ended');
  assert.equal(v.topicId, chain.topicId);
  assert.match(String(v.mirrorUrl), /^https:\/\/testnet\.mirrornode\.hedera\.com\/api\/v1$/);
  assert.ok(v.snapshot.reveal, 'revealed at the round end');
  assert.equal(verifySnapshotReveal(v.snapshot.commit!, v.snapshot.reveal!), true);
  const start = v.messages.find((m) => m.type === 'round_start');
  assert.equal(start?.json.snapshotCommit, v.snapshot.commit);
  assert.ok(v.plans.length >= 1);
  for (const plan of v.plans) {
    assert.ok(plan.reveal, `plan ${plan.planId} revealed by the round end`);
    assert.equal(verifyPlanReveal(plan.commit, plan.reveal!), true);
    const commitMsg = v.messages.find((m) => m.type === 'shark_plan_commit' && m.json.planId === plan.planId);
    assert.equal(commitMsg?.json.commit, plan.commit);
  }
  const lines = v.payouts.lines.map((l): PayoutLine => [l.playerId, l.accountId, l.pointsMp, l.units]);
  assert.equal(payoutHash({ roundId: '1', potUnits: BigInt(v.payouts.potUnits!), lines }), v.payouts.hash);
  assert.equal(v.messages.find((m) => m.type === 'round_end')?.json.payoutHash, v.payouts.hash);
  assert.ok(v.payouts.lines.every((l) => l.txUrl?.startsWith('https://hashscan.io/testnet/transaction/')));
  for (const type of ['round_start', 'lock', 'unlock', 'shark_plan_commit', 'shark_plan_reveal', 'snapshot_reveal', 'round_payouts', 'round_end']) {
    assert.ok(v.messages.some((m) => m.type === type), `${type} is in the round's HCS log`);
  }

  await server.shark.runTool({ tool: 'plan', intent: 'real_exit', horizonSeconds: 60, note: 'round 2 secret plan' }, now);
  const live = (await call('GET', '/api/rounds/2/verify')).json as VerifyResponse;
  assert.equal(live.snapshot.reveal, null);
  assert.ok(live.plans.length >= 1 && live.plans.every((p) => p.reveal === null));
  const [secret] = await q(`select snapshot_reveal_json as s from sharkbluff.rounds where id = 2`);
  const salts = [secret.s.salt, ...(await q(`select reveal_json->>'salt' as salt from sharkbluff.shark_plans where round_id = 2`)).map((r) => r.salt)];
  const raw = JSON.stringify(live);
  for (const salt of salts) assert.ok(!raw.includes(salt), 'an unrevealed salt was served');
  assert.equal((await call('GET', '/api/rounds/999/verify')).status, 404);
  assert.equal((await call('GET', '/api/rounds/abc/verify')).status, 404);
});

test('an early end unfreezes open locks at once, so payouts reach them; points stop at the end', async () => {
  const round2 = (await state()).round!;
  now = Number(round2.startMs) + 1_000;
  const bobLock = await lock(bob, 'L');
  assert.equal(bobLock.status, 200);
  assert.ok(chain.frozen.has(bob.accountId));

  now += 20_000;
  assert.equal((await admin('/api/admin/round/end')).status, 200);
  assert.equal(chain.frozen.has(bob.accountId), false, 'unfrozen at the round end, before its planned lock end');
  const [unlock] = await q(`select json from sharkbluff.ledger where kind = 'unlock' and player_id = $1 order by id desc limit 1`, [bob.id]);
  assert.equal(unlock.json.mode, 'timer');
  const [paid] = await q(`select status, points from sharkbluff.payouts where round_id = 2 and player_id = $1`, [bob.id]);
  assert.equal(paid.status, 'paid');
  const atEnd = (await state(bob.cookie)).me!.points;
  assert.equal(mp(atEnd), paid.points);
  now += 60_000;
  assert.equal((await state(bob.cookie)).me!.points, atEnd, 'no accrual after the end');
  assert.equal((await state(bob.cookie)).me!.locked, null);
});

test('recovery: an unconfirmed fee restore and an unconfirmed freeze are applied exactly once', async () => {
  const ends = Number((await state()).round!.cashoutEndsMs);
  now = ends + 1;
  chain.opsPlan.push({ throw: 'after' });
  await server.clock.tick(now);
  assert.equal(chain.feeOn, true, 'the restore executed on the network');
  assert.equal((await state()).round?.status, 'cashout', 'but the server has not seen it yet');
  now += 16_000;
  await server.clock.tick(now);
  assert.equal((await state()).round?.status, 'cashout', 'the clock does not resubmit while the outcome is unknown');
  assert.equal(await server.recovery.runOnce(), 1);
  assert.equal((await state()).round?.status, 'ended');
  assert.equal(await server.recovery.runOnce(), 0);
  const [restores] = await q(`select count(*)::int as n from sharkbluff.ledger where kind = 'fee_restore'`);
  assert.equal(restores.n, 2, 'one per round');

  assert.equal((await admin('/api/admin/round/start', { seconds: 600 })).status, 200);
  now += 1_000;
  chain.opsPlan.push({ throw: 'after' });
  const pending = await lock(dave, 'S');
  assert.equal(pending.status, 202);
  assert.ok(chain.frozen.has(dave.accountId));
  assert.equal((await state(dave.cookie)).me!.locked, null, 'not applied before it is confirmed');
  now += 16_000;
  assert.equal(await server.recovery.runOnce(), 1);
  const locked = (await state(dave.cookie)).me!.locked;
  assert.equal(locked?.frozen, true);
  assert.equal(locked?.scheduleId, null, 'a recovered lock has no schedule: the server unfreezes it');
  now = Number(locked!.untilMs) + 1;
  await server.locks.tick(now);
  assert.equal(chain.frozen.has(dave.accountId), false);
  assert.equal((await state(dave.cookie)).me!.locked, null);
});

test('mirror reconciliation: a transfer the server did not make is recorded, forfeits points and fixes the balance', async () => {
  now += SETTLE_MARGIN_MS + 1_000;
  const before = (await state(carol.cookie)).me!;
  assert.ok(mp(before.points) > 0n);
  const held = chain.tokens.get(carol.accountId)!;
  const txId = chain.externalTransfer(carol.accountId, alice.accountId, 100n);
  now += 1_000;
  assert.equal(await server.reconciler.runOnce(now), 2, "carol's outflow and alice's inflow are both explained and applied");
  const carolNow = (await state(carol.cookie)).me!;
  assert.equal(units(carolNow.balance.diam), held - 100n);
  assert.equal(carolNow.points, '0', 'an outflow forfeits unpaid points (FORFEIT_MODE=all)');
  const external = await q(`select player_id, token_units from sharkbluff.ledger where kind = 'external' and tx_id = $1 order by player_id`, [txId]);
  assert.deepEqual(external, [
    { player_id: BigInt(alice.id), token_units: 80n },
    { player_id: BigInt(carol.id), token_units: -100n },
  ]);
  assert.equal(units((await state(alice.cookie)).me!.balance.diam), chain.tokens.get(alice.accountId), 'the inflow is tracked (taxed 20% on the way)');
  assert.equal(await server.reconciler.runOnce(now), 0, 'nothing left to fix');
});

test('no response exposes keys, sealed keys, session hashes or an unrevealed salt', async () => {
  const [open] = await q(`select snapshot_reveal_json as s from sharkbluff.rounds where status = 'live'`);
  const unrevealed = [open.s.salt, ...(await q(`select reveal_json->>'salt' as salt from sharkbluff.shark_plans where revealed_ms is null`)).map((r) => r.salt)];
  assert.ok(bodies.length > 50);
  for (const body of bodies) {
    assert.doesNotMatch(body, /"(enc_?key|encKey|session_?hash|sessionHash|privateKey|reveal_json)"/);
    for (const value of unrevealed) assert.ok(!body.includes(value), 'an unrevealed secret appeared in a response');
  }
});
