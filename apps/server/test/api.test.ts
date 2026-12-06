// Integration tests of the real server (routes, services, repositories,
// migrations) against a real PostgreSQL engine (PGlite, see support/db.ts),
// with a FAKE Hedera gateway (support/fakeChain.ts). They prove the server's
// logic only: they do not prove Supabase or Hedera connectivity.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { buyCost, diamToUnits, quoteSell, tinybarsToHbar, unitsToDiam, type GameState } from '@shark-bluff/core';
import { parseGameConfig } from '../src/config.ts';
import { assembleServer, type ServerParts } from '../src/server.ts';
import { hashToken, SESSION_COOKIE } from '../src/security/session.ts';
import { FakeChain } from './support/fakeChain.ts';
import { startTestDb, type TestDb } from './support/db.ts';

const ENCRYPTION_KEY = randomBytes(32).toString('hex');
const ADMIN = 'admin-token-for-tests-0123456789';
// Phase 1 behavior in isolation: no Shark funding at round start (Phase 2 tests cover it).
const GAME = parseGameConfig({ SHARK_START_TOKENS: '0', SHARK_START_HBAR: '0' });
const T0 = 1_800_000_000_000;

let now = T0;
const clock = () => now;
let db: TestDb;
let chain: FakeChain;
let server: ServerParts;
/** Every response body the tests saw, for the secret-exposure check. */
const bodies: string[] = [];
const tokens: string[] = [];

interface Res {
  status: number;
  json: any;
  cookie: string | null;
  raw: string;
}

async function call(
  method: 'GET' | 'POST',
  url: string,
  opts: { body?: unknown; cookie?: string | null; ip?: string; headers?: Record<string, string> } = {},
): Promise<Res> {
  const res = await server.app.inject({
    method,
    url,
    ...(opts.body !== undefined ? { payload: opts.body as object } : {}),
    headers: { ...(opts.cookie ? { cookie: `${SESSION_COOKIE}=${opts.cookie}` } : {}), ...opts.headers },
    remoteAddress: opts.ip ?? '127.0.0.1',
  });
  bodies.push(res.body);
  const setCookie = res.headers['set-cookie'];
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  const token = header ? new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(header)?.[1] ?? null : null;
  if (token) tokens.push(token);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, cookie: token, raw: header ?? '' };
}

const join = (handle: string, opts: { requestId?: string; ip?: string; cookie?: string | null } = {}) =>
  call('POST', '/api/join', {
    body: { handle, requestId: opts.requestId ?? randomUUID() },
    ...(opts.ip ? { ip: opts.ip } : {}),
    ...(opts.cookie ? { cookie: opts.cookie } : {}),
  });

const state = async (cookie?: string | null): Promise<GameState> => (await call('GET', '/api/state', { cookie: cookie ?? null })).json;

async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.pool.query(sql, params)).rows as T[];
}

before(async () => {
  db = await startTestDb();
  chain = new FakeChain(clock);
  server = await assembleServer({
    pool: db.pool,
    game: GAME,
    chain,
    chainProblem: null,
    encryptionKey: ENCRYPTION_KEY,
    adminToken: ADMIN,
    publicBaseUrl: 'http://localhost:5173',
    production: false,
    trustProxy: false,
    joinLimits: { perIp: 10, global: 100, windowMs: 600_000 },
    ensParentName: 'sharkbluff.eth',
    now: clock,
    logLevel: 'silent',
  });
});

after(async () => {
  await server?.close();
  await db?.stop();
});

let alice: { cookie: string; accountId: string; playerId: string };

test('join: a handle becomes one funded custodial account and an httpOnly session', async () => {
  const res = await join('Alice');
  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'ready');
  const p = res.json.player;
  assert.equal(p.handle, 'alice');
  assert.match(p.accountId, /^0\.0\.\d+$/);
  assert.equal(p.startHbar, '20');
  assert.match(p.accountUrl, /^https:\/\/hashscan\.io\/testnet\/account\/0\.0\.\d+$/);
  assert.match(p.joinTxUrl, /^https:\/\/hashscan\.io\/testnet\/transaction\/0\.0\.2@\d+\.\d+$/);
  assert.deepEqual(p.ens, { name: 'alice.sharkbluff.eth', status: 'pending' });
  assert.equal(typeof res.json.joinMs, 'number');
  assert.match(res.raw, /HttpOnly/);
  assert.match(res.raw, /SameSite=Lax/);
  assert.doesNotMatch(res.raw, /Secure/); // http://localhost in development
  assert.ok(res.cookie);
  assert.equal(chain.calls.createAccount, 1);
  assert.equal(chain.hbar.get(p.accountId), 2_000_000_000n);
  alice = { cookie: res.cookie, accountId: p.accountId, playerId: p.playerId };

  // At rest: the key is sealed, the session is a hash, the funding tx is in the ledger.
  const [row] = await q('select enc_key, session_hash, status from sharkbluff.players where id = $1', [p.playerId]);
  assert.match(row.enc_key, /^v1:/);
  assert.equal(row.session_hash, hashToken(res.cookie));
  assert.equal(row.status, 'ready');
  const ledger = await q('select kind, tx_id, tinybars from sharkbluff.ledger where player_id = $1', [p.playerId]);
  assert.deepEqual(ledger, [{ kind: 'join', tx_id: p.joinTxId, tinybars: 2_000_000_000n }]);
  const ops = await q('select kind, status, tx_id from sharkbluff.chain_ops where player_id = $1', [p.playerId]);
  assert.deepEqual(ops, [{ kind: 'account_create', status: 'success', tx_id: p.joinTxId }]);
});

test('join: invalid, reserved and already-taken (after normalization) handles are refused', async () => {
  const before = chain.calls.createAccount;
  for (const handle of ['', 'a.b', 'x', 'shark', 'Bot-1', 'has space']) {
    const res = await join(handle);
    assert.equal(res.status, 400, `handle '${handle}'`);
    assert.equal(res.json.error, 'invalid_handle');
  }
  const taken = await join('ALICE');
  assert.equal(taken.status, 409);
  assert.equal(taken.json.error, 'handle_taken');
  assert.equal(chain.calls.createAccount, before, 'no account is created for refused handles');
  const malformed = await call('POST', '/api/join', { body: { handle: 42 } });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.json.error, 'bad_request');
});

test('join: repeated clicks and retries of one attempt create exactly one account', async () => {
  const before = chain.calls.createAccount;
  const requestId = randomUUID();
  chain.latencyMs = 40;
  const results = await Promise.all([1, 2, 3].map(() => join('bob', { requestId })));
  chain.latencyMs = 0;
  for (const res of results) {
    assert.equal(res.status, 200);
    assert.equal(res.json.player.playerId, results[0]!.json.player.playerId);
  }
  assert.equal(chain.calls.createAccount, before + 1);

  // A later retry of the same attempt (e.g. the response was lost) reissues the session only.
  const retry = await join('bob', { requestId });
  assert.equal(retry.status, 200);
  assert.equal(retry.json.player.playerId, results[0]!.json.player.playerId);
  assert.ok(retry.cookie);
  assert.equal(chain.calls.createAccount, before + 1);
  assert.equal((await state(retry.cookie)).me?.handle, 'bob');
});

test('session restore: the cookie brings the player back after a reload; nothing without it', async () => {
  const me = (await state(alice.cookie)).me;
  assert.equal(me?.handle, 'alice');
  assert.equal(me?.accountId, alice.accountId);
  assert.equal(me?.balance.hbar, '20');
  assert.equal(me?.balance.diam, '0');
  assert.equal((await state()).me, null);
  assert.equal((await state('A'.repeat(43))).me, null);

  // Joining again from a browser that already has a session returns that player.
  const again = await join('someone-else', { cookie: alice.cookie });
  assert.equal(again.status, 200);
  assert.equal(again.json.player.handle, 'alice');
  assert.equal(again.cookie, null);
});

test('join failure: a Hedera rejection frees the handle; a new attempt succeeds', async () => {
  chain.plan.push({ fail: 'INSUFFICIENT_PAYER_BALANCE' });
  const failed = await join('carol');
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error, 'hedera_rejected');
  assert.match(failed.json.message, /INSUFFICIENT_PAYER_BALANCE/);
  const [row] = await q(`select status from sharkbluff.players where handle = 'carol'`);
  assert.equal(row.status, 'failed');

  const ok = await join('carol');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.player.status, 'ready');
});

test('join timeout after execution: pending, then recovery finishes it from the receipt', async () => {
  const before = chain.calls.createAccount;
  chain.plan.push({ throw: 'after' });
  const res = await join('dave');
  assert.equal(res.status, 202);
  assert.equal(res.json.status, 'pending');
  assert.equal(res.json.player.accountId, null);
  assert.ok(res.json.player.joinTxId, 'the pending transaction ID is shown');
  assert.equal((await state(res.cookie)).me?.status, 'creating');

  now += 20_000;
  assert.equal(await server.recovery.runOnce(), 1);
  const me = (await state(res.cookie)).me;
  assert.equal(me?.status, 'ready');
  assert.match(me?.accountId ?? '', /^0\.0\.\d+$/);
  assert.equal(me?.balance.hbar, '20');
  assert.equal(chain.calls.createAccount, before + 1, 'recovery never resubmits');
  assert.equal(await server.recovery.runOnce(), 0);
});

test('join timeout before execution: recovery fails it once the transaction can no longer execute', async () => {
  chain.plan.push({ throw: 'before' });
  const res = await join('erin');
  assert.equal(res.status, 202);
  now += 20_000;
  assert.equal(await server.recovery.runOnce(), 0, 'no receipt yet, still inside the valid window');
  now += 4 * 60_000;
  assert.equal(await server.recovery.runOnce(), 1);
  assert.equal((await state(res.cookie)).me, null);
  assert.equal((await join('erin')).status, 200, 'the handle is free again');
});

test('join rate limit: per network address, counting only attempts that create accounts', async () => {
  const ip = '203.0.113.7';
  assert.equal((await join('x', { ip })).status, 400, 'invalid handles do not count');
  const statuses = [];
  for (let n = 1; n <= 11; n += 1) statuses.push((await join(`rl-${n}`, { ip })).status);
  assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
  assert.equal((await join('rl-h', { ip: '203.0.113.8' })).status, 200, 'other addresses are unaffected');
});

test('chain not configured: join answers 503 and state still works', async () => {
  const other = await assembleServer({
    pool: db.pool,
    game: GAME,
    chain: null,
    chainProblem: 'missing OPERATOR_ID',
    encryptionKey: null,
    adminToken: null,
    publicBaseUrl: null,
    production: false,
    trustProxy: false,
    joinLimits: { perIp: 5, global: 5, windowMs: 1000 },
    ensParentName: null,
    now: clock,
    logLevel: 'silent',
  });
  try {
    const res = await other.app.inject({ method: 'POST', url: '/api/join', payload: { handle: 'frank' } });
    assert.equal(res.statusCode, 503);
    assert.equal(res.json().error, 'chain_unavailable');
    const st = await other.app.inject({ method: 'GET', url: '/api/state' });
    assert.equal(st.statusCode, 200);
    assert.equal(st.json().chain.configured, false);
    const admin = await other.app.inject({ method: 'POST', url: '/api/admin/round/start', payload: {} });
    assert.equal(admin.statusCode, 503);
  } finally {
    await other.close();
  }
});

test('admin: round start/end require the admin token', async () => {
  assert.equal((await call('POST', '/api/admin/round/start', { body: {} })).status, 401);
  const wrong = await call('POST', '/api/admin/round/start', { body: {}, headers: { authorization: 'Bearer wrong-token-wrong-token' } });
  assert.equal(wrong.status, 401);
  const bad = await call('POST', '/api/admin/round/start', { body: { seconds: 5 }, headers: { authorization: `Bearer ${ADMIN}` } });
  assert.equal(bad.status, 400);
});

test('buy: one atomic swap; balances, ledger and the streak update; points accrue', async () => {
  const start = await call('POST', '/api/admin/round/start', { body: {}, headers: { authorization: `Bearer ${ADMIN}` } });
  assert.equal(start.status, 200);
  assert.equal(start.json.round.status, 'live');
  assert.equal(start.json.round.roundSeconds, 600);
  const again = await call('POST', '/api/admin/round/start', { body: {}, headers: { authorization: `Bearer ${ADMIN}` } });
  assert.equal(again.status, 409);

  const swapsBefore = chain.calls.swap;
  const res = await call('POST', '/api/buy', { body: { hbar: '1', requestId: randomUUID() }, cookie: alice.cookie });
  assert.equal(res.status, 200);
  assert.equal(res.json.kind, 'buy');
  // From zero supply, 1 HBAR buys 99.90 DIAM for 99,999,801 tinybars (core curve test).
  assert.equal(res.json.diam, '99.9');
  assert.equal(res.json.hbar, tinybarsToHbar(99_999_801n));
  assert.match(res.json.txUrl, /^https:\/\/hashscan\.io\/testnet\/transaction\/0\.0\.9001@/);
  assert.equal(chain.calls.swap, swapsBefore + 1, 'one transaction for both legs');
  assert.equal(chain.tokens.get(alice.accountId), 9_990n);
  assert.equal(chain.hbar.get(alice.accountId), 2_000_000_000n - 99_999_801n);
  assert.equal(chain.tokens.get(chain.houseId), 1_000_000_000n - 9_990n);

  const [pos] = await q('select token_units, tinybars from sharkbluff.positions where player_id = $1', [alice.playerId]);
  assert.deepEqual(pos, { token_units: 9_990n, tinybars: 2_000_000_000n - 99_999_801n });
  const [ledger] = await q(`select tinybars, token_units from sharkbluff.ledger where kind = 'buy' and player_id = $1`, [alice.playerId]);
  assert.deepEqual(ledger, { tinybars: -99_999_801n, token_units: 9_990n });

  // 60 s later: 99.9 DIAM × 1.0 × 60 s = 5,994 points, and the 1.5x tier has begun.
  now += 60_000;
  const s = await state(alice.cookie);
  assert.equal(s.me?.points, '5994');
  assert.equal(s.me?.streak.multiplier, '1.5');
  assert.equal(s.me?.pointsPerSecond, '149.85');
  assert.equal(s.market.circulatingDiam, '99.9');
  assert.equal(s.leaderboard[0]?.handle, 'alice');
  assert.equal(s.trades[0]?.kind, 'buy');
  assert.equal(s.trades[0]?.handle, 'alice');
});

test('sell: the dry run shows the exact PRP §4.4 text; the sell pays 20% to POT and forfeits points', async () => {
  now += 30_000; // + 99.9 × 1.5 × 30 s = 4,495.5 → 10,489.5 points
  const circulating = 9_990n;
  const expected = quoteSell(GAME.curve, { circulatingUnits: circulating, units: diamToUnits('10'), tax: GAME.tax });

  const preview = await call('POST', '/api/sell', { body: { tokens: '10', dryRun: true }, cookie: alice.cookie });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.warning, 'Sell now and lose 10489.5 pts and pay 2 DIAM tax to the pot.');
  assert.equal(preview.json.refundHbar, tinybarsToHbar(expected.refundTinybars));
  const swapsBefore = chain.calls.swap;

  const requestId = randomUUID();
  const sold = await call('POST', '/api/sell', { body: { tokens: '10', requestId }, cookie: alice.cookie });
  assert.equal(sold.status, 200);
  assert.equal(sold.json.taxDiam, '2');
  assert.equal(sold.json.pointsLost, '10489.5');
  assert.equal(sold.json.hbar, tinybarsToHbar(expected.refundTinybars));
  assert.equal(chain.calls.swap, swapsBefore + 1);
  assert.equal(chain.tokens.get(chain.potId), 200n);
  assert.equal(chain.tokens.get(alice.accountId), 8_990n);
  // The DIAM goes to the sell desk, not to HOUSE: Hedera exempts the treasury from
  // custom fees (VERIFY S1), so only a credit to the desk pays the exit tax.
  assert.equal(chain.tokens.get(chain.deskId), 800n);
  assert.equal(chain.tokens.get(chain.houseId), 1_000_000_000n - 9_990n);

  const s = await state(alice.cookie);
  assert.equal(s.me?.points, '0'); // FORFEIT_MODE=all
  assert.equal(s.me?.streak.multiplier, '1'); // the streak restarted now
  assert.equal(s.me?.balance.diam, '89.9');
  assert.equal(s.market.potDiam, '2');
  assert.equal(s.market.circulatingDiam, '91.9'); // POT's 2 DIAM still circulate
  const [ledger] = await q(`select fee_units, json from sharkbluff.ledger where kind = 'sell' and tx_id = $1`, [sold.json.txId]);
  assert.equal(ledger.fee_units, 200n);
  assert.equal(ledger.json.taxMismatch, false);

  // Replaying the same request returns the original result without trading again.
  const replay = await call('POST', '/api/sell', { body: { tokens: '10', requestId }, cookie: alice.cookie });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.txId, sold.json.txId);
  assert.equal(chain.calls.swap, swapsBefore + 1);
});

test('trades are validated before anything is signed', async () => {
  const swapsBefore = chain.calls.swap;
  assert.equal((await call('POST', '/api/buy', { body: { hbar: '1' } })).status, 401);
  for (const hbar of ['0', '-1', 'abc', '1.000000001']) {
    assert.equal((await call('POST', '/api/buy', { body: { hbar }, cookie: alice.cookie })).status, 400, `hbar '${hbar}'`);
  }
  const rich = await call('POST', '/api/buy', { body: { hbar: '1000' }, cookie: alice.cookie });
  assert.equal(rich.json.error, 'insufficient_hbar');
  const oversell = await call('POST', '/api/sell', { body: { tokens: '5000' }, cookie: alice.cookie });
  assert.equal(oversell.json.error, 'insufficient_diam');
  const badId = await call('POST', '/api/buy', { body: { hbar: '1', requestId: 'nope' }, cookie: alice.cookie });
  assert.equal(badId.status, 400);
  const crossSite = await call('POST', '/api/buy', {
    body: { hbar: '1' },
    cookie: alice.cookie,
    headers: { origin: 'https://evil.example' },
  });
  assert.equal(crossSite.status, 403);
  assert.equal(chain.calls.swap, swapsBefore);
});

test('a rejected trade changes nothing; a timed-out one is reconciled exactly once', async () => {
  const before = (await state(alice.cookie)).me!.balance;
  chain.plan.push({ fail: 'INSUFFICIENT_ACCOUNT_BALANCE' });
  const rejected = await call('POST', '/api/buy', { body: { hbar: '1' }, cookie: alice.cookie });
  assert.equal(rejected.status, 502);
  assert.deepEqual((await state(alice.cookie)).me!.balance, before);

  chain.plan.push({ throw: 'after' });
  const pending = await call('POST', '/api/buy', { body: { hbar: '1' }, cookie: alice.cookie });
  assert.equal(pending.status, 202);
  assert.equal(pending.json.status, 'pending');
  assert.deepEqual((await state(alice.cookie)).me!.balance, before, 'not applied before it is confirmed');

  now += 16_000;
  assert.equal(await server.recovery.runOnce(), 1);
  const after = (await state(alice.cookie)).me!.balance;
  assert.notDeepEqual(after, before);
  assert.equal(await server.recovery.runOnce(), 0);
  const rows = await q('select count(*)::int as n from sharkbluff.ledger where tx_id = $1', [pending.json.txId]);
  assert.equal(rows[0].n, 1);
  // The fake chain and the server agree on the player's balances.
  assert.equal(after.diam, unitsToDiam(chain.tokens.get(alice.accountId)!));
  assert.equal(after.hbar, tinybarsToHbar(chain.hbar.get(alice.accountId)!));
});

test('SSE: full state on connect, then a diff with the trade', async () => {
  const address = await server.app.listen({ host: '127.0.0.1', port: 0 });
  const abort = new AbortController();
  try {
    const res = await fetch(`${address}/api/stream`, {
      headers: { cookie: `${SESSION_COOKIE}=${alice.cookie}` },
      signal: abort.signal,
    });
    assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const nextEvent = async (): Promise<{ event: string; data: any }> => {
      for (;;) {
        const end = buffer.indexOf('\n\n');
        if (end >= 0) {
          const chunk = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = /^event: (.+)$/m.exec(chunk)?.[1];
          const data = /^data: (.+)$/m.exec(chunk)?.[1];
          if (event && data) return { event, data: JSON.parse(data) };
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += decoder.decode(value, { stream: true });
      }
    };
    const first = await nextEvent();
    bodies.push(JSON.stringify(first.data));
    assert.equal(first.event, 'state');
    assert.equal(first.data.me.handle, 'alice');

    const buy = await call('POST', '/api/buy', { body: { hbar: '0.5' }, cookie: alice.cookie });
    assert.equal(buy.status, 200);
    const diff = await nextEvent();
    bodies.push(JSON.stringify(diff.data));
    assert.equal(diff.event, 'diff');
    assert.equal(diff.data.trade.txId, buy.json.txId);
    assert.equal(diff.data.trade.handle, 'alice');
    assert.ok(diff.data.market && diff.data.chartPoint && diff.data.leaderboard);
    assert.equal(diff.data.me.handle, 'alice');
  } finally {
    abort.abort();
  }
});

test('no response ever exposes keys, sealed keys, session hashes or secrets', async () => {
  bodies.push(JSON.stringify(await state(alice.cookie)));
  const [secrets] = await q('select enc_key, session_hash, public_key from sharkbluff.players where id = $1', [alice.playerId]);
  const forbiddenFields = /"(enc_?key|encKey|session_?hash|sessionHash|private_?key|privateKey|privateKeyDer|public_key|join_request_id)"/;
  const forbiddenValues = [ENCRYPTION_KEY, ADMIN, secrets.enc_key, secrets.session_hash, '302e020100300506032b6570', ...tokens];
  assert.ok(bodies.length > 40, `checked ${bodies.length} bodies`);
  for (const body of bodies) {
    assert.doesNotMatch(body, forbiddenFields);
    for (const value of forbiddenValues) assert.ok(!body.includes(value), 'a secret value appeared in a response');
  }
});

test('buy cost helper agrees with the server (sanity check of the shared core)', () => {
  assert.equal(buyCost(GAME.curve, 0n, 9_990n), 99_999_801n);
});
