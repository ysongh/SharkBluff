// ENS records (PRP §7) through the real server on PGlite, with a FAKE Hedera
// gateway and a FAKE Sepolia writer. They prove the queue logic only: writing
// to Sepolia is for the S5 spike, `pnpm ens:setup` and `pnpm e2e`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { GameState } from '@shark-bluff/core';
import type { EnsWriter } from '../src/chain/ensJobs.ts';
import { EnsService } from '../src/chain/ensJobs.ts';
import { parseGameConfig } from '../src/config.ts';
import { insertPlayer, markPlayerReady } from '../src/db/repos/players.ts';
import { SESSION_COOKIE } from '../src/security/session.ts';
import { assembleServer, type ServerParts } from '../src/server.ts';
import { startTestDb, type TestDb } from './support/db.ts';
import { FakeChain } from './support/fakeChain.ts';

class FakeEnsWriter implements EnsWriter {
  readonly prepared: Array<{ name: string; records: Record<string, string>; hash: string }> = [];
  readonly broadcasts: string[] = [];
  readonly outcomes = new Map<string, 'success' | 'reverted' | null>();
  /** Errors for the next prepare() calls (a simulation revert, an RPC failure). */
  readonly prepareErrors: string[] = [];
  #n = 0;

  async prepare(name: string, records: Record<string, string>) {
    const error = this.prepareErrors.shift();
    if (error) throw new Error(error);
    this.#n += 1;
    const hash = `0x${this.#n.toString(16).padStart(64, '0')}`;
    this.prepared.push({ name, records, hash });
    return { hash, raw: `0xsigned${this.#n}` };
  }

  async broadcast(raw: string) {
    this.broadcasts.push(raw);
  }

  async status(hash: string) {
    return this.outcomes.get(hash) ?? null;
  }
}

const ADMIN = 'admin-token-for-ens-tests-01234567';
const PARENT = 'sharkbluff.eth';
const BASE = 'https://play.example.test';
let now = 1_800_000_000_000;
let db: TestDb;
let chain: FakeChain;
let writer: FakeEnsWriter;
let server: ServerParts;
const bodies: string[] = [];

async function call(method: 'GET' | 'POST', url: string, opts: { body?: object; cookie?: string; admin?: boolean } = {}) {
  const res = await server.app.inject({
    method,
    url,
    ...(opts.body ? { payload: opts.body } : {}),
    headers: {
      ...(opts.cookie ? { cookie: `${SESSION_COOKIE}=${opts.cookie}` } : {}),
      ...(opts.admin ? { authorization: `Bearer ${ADMIN}` } : {}),
    },
  });
  bodies.push(res.body);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, cookie: /sb_session=([^;]+)/.exec(String(res.headers['set-cookie']))?.[1] ?? '' };
}

async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.pool.query(sql, params)).rows as T[];
}

before(async () => {
  db = await startTestDb();
  chain = new FakeChain(() => now);
  writer = new FakeEnsWriter();
  server = await assembleServer({
    pool: db.pool,
    game: parseGameConfig({ SHARK_START_TOKENS: '0', SHARK_START_HBAR: '0' }),
    chain,
    chainProblem: null,
    encryptionKey: randomBytes(32).toString('hex'),
    adminToken: ADMIN,
    publicBaseUrl: BASE,
    production: false,
    trustProxy: false,
    joinLimits: { perIp: 100, global: 100, windowMs: 600_000 },
    ensParentName: PARENT,
    ensWriter: writer,
    now: () => now,
    logLevel: 'silent',
  });
});

after(async () => {
  await server?.close();
  await db?.stop();
});

let alice = '';

test('a join only queues the profile records: nothing is sent during the join', async () => {
  const joined = await call('POST', '/api/join', { body: { handle: 'alice', requestId: randomUUID() } });
  assert.equal(joined.status, 200);
  alice = joined.cookie;
  assert.equal(writer.prepared.length, 0, 'the join did not wait for ENS');
  const [job] = await q(`select name, status, records_json from sharkbluff.ens_jobs`);
  assert.equal(job.name, 'alice.sharkbluff.eth');
  assert.equal(job.status, 'pending');
  assert.deepEqual(job.records_json, {
    description: 'A Shark Bluff player (Hedera testnet, play money).',
    url: BASE,
    'com.sharkbluff.role': 'player',
    'com.sharkbluff.hedera': joined.json.player.accountId,
  });
  const s: GameState = (await call('GET', '/api/state', { cookie: alice })).json;
  assert.deepEqual(s.me?.ens, { name: 'alice.sharkbluff.eth', status: 'pending' });
  assert.deepEqual(s.ens, { parent: PARENT, writes: true });
  assert.equal(s.shark?.ensName, 'shark.sharkbluff.eth');
});

test('the worker stores the hash before broadcasting, then confirms from the receipt', async () => {
  await server.ens.tick(now);
  assert.equal(writer.prepared.length, 1);
  const [sent] = await q(`select status, tx_hash, raw_tx from sharkbluff.ens_jobs where name = 'alice.sharkbluff.eth'`);
  assert.equal(sent.status, 'sent');
  assert.equal(sent.tx_hash, writer.prepared[0]!.hash);
  assert.deepEqual(writer.broadcasts, [sent.raw_tx]);

  now += 5_000;
  await server.ens.tick(now);
  assert.equal(writer.prepared.length, 1, 'nothing new while the transaction is unconfirmed');
  writer.outcomes.set(sent.tx_hash, 'success');
  now += 5_000;
  await server.ens.tick(now);
  const me = (await call('GET', '/api/state', { cookie: alice })).json.me;
  assert.equal(me.ens.status, 'active');
  assert.equal(me.ensTxUrl, `https://sepolia.etherscan.io/tx/${sent.tx_hash}`);
});

test('one transaction in flight; later records for a name merge into one pending multicall', async () => {
  await server.bots.create(1);
  const bob = await call('POST', '/api/join', { body: { handle: 'bob', requestId: randomUUID() } });
  assert.equal(bob.status, 200);
  const [bot] = await q(`select records_json from sharkbluff.ens_jobs where name = 'bot-paper-1.sharkbluff.eth'`);
  assert.equal(bot.records_json['com.sharkbluff.role'], 'bot');

  await server.ens.tick(now);
  assert.equal(writer.prepared.at(-1)?.name, 'bot-paper-1.sharkbluff.eth');
  now += 5_000;
  await server.ens.tick(now);
  assert.equal(writer.prepared.at(-1)?.name, 'bot-paper-1.sharkbluff.eth', "bob waits for the bot's transaction");
  writer.outcomes.set(writer.prepared.at(-1)!.hash, 'success');
  now += 5_000;
  await server.ens.tick(now);
  assert.equal(writer.prepared.at(-1)?.name, 'bob.sharkbluff.eth');
  writer.outcomes.set(writer.prepared.at(-1)!.hash, 'success');
  now += 5_000;
  await server.ens.tick(now);
});

test('round end: every player of the round and the Shark get their stats, one multicall per name', async () => {
  await call('POST', '/api/buy', { body: { hbar: '2' }, cookie: alice });
  assert.equal((await call('POST', '/api/admin/round/start', { body: { seconds: 600 }, admin: true })).status, 200);
  now += 200_000;
  assert.equal((await call('POST', '/api/admin/round/end', { admin: true })).status, 200);
  const jobs = await q(`select name, records_json from sharkbluff.ens_jobs where status = 'pending' order by id`);
  const byName = new Map(jobs.map((j) => [j.name, j.records_json]));
  assert.deepEqual(byName.get('alice.sharkbluff.eth'), {
    'com.sharkbluff.best_streak_seconds': '200',
    'com.sharkbluff.crashes_survived': '0',
    'com.sharkbluff.rounds_played': '1',
    'com.sharkbluff.top3_finishes': '1',
  });
  const shark = byName.get('shark.sharkbluff.eth');
  assert.equal(shark?.['com.sharkbluff.rounds_beat_crowd'], '0');
  assert.equal(shark?.['com.sharkbluff.rounds_lost'], '1', 'a PnL of 0 does not beat the crowd');
  assert.equal(shark?.['com.sharkbluff.pnl_hbar_total'], '0');
  assert.equal(byName.has('bob.sharkbluff.eth'), false, 'bob held nothing this round');
});

test('failures: a reverted simulation retries then fails; a reverted or unmined transaction is handled', async () => {
  // Drain the round-end jobs first.
  for (let i = 0; i < 6; i += 1) {
    await server.ens.tick(now);
    const last = writer.prepared.at(-1);
    if (last) writer.outcomes.set(last.hash, 'success');
    now += 5_000;
  }
  const open = await q(`select count(*)::int as n from sharkbluff.ens_jobs where status in ('pending', 'sent')`);
  assert.equal(open[0].n, 0);

  const carol = await call('POST', '/api/join', { body: { handle: 'carol', requestId: randomUUID() } });
  writer.prepareErrors.push(...Array.from({ length: 5 }, () => 'execution reverted: missing ROLE_SET_TEXT'));
  for (let i = 0; i < 5; i += 1) {
    await server.ens.tick(now);
    now += 31_000 * (i + 1);
  }
  const [failed] = await q(`select status, attempts, error from sharkbluff.ens_jobs where name = 'carol.sharkbluff.eth'`);
  assert.deepEqual(failed, { status: 'failed', attempts: 5, error: 'execution reverted: missing ROLE_SET_TEXT' });
  assert.equal((await call('GET', '/api/state', { cookie: carol.cookie })).json.me.ens.status, 'failed');

  await call('POST', '/api/join', { body: { handle: 'dave', requestId: randomUUID() } });
  await server.ens.tick(now);
  const daveHash = writer.prepared.at(-1)!.hash;
  writer.outcomes.set(daveHash, 'reverted');
  now += 5_000;
  await server.ens.tick(now);
  const [reverted] = await q(`select status, error from sharkbluff.ens_jobs where tx_hash = $1`, [daveHash]);
  assert.deepEqual(reverted, { status: 'failed', error: 'reverted' });

  await call('POST', '/api/join', { body: { handle: 'erin', requestId: randomUUID() } });
  await server.ens.tick(now);
  const erin = writer.prepared.at(-1)!;
  const broadcasts = writer.broadcasts.length;
  now += 91_000;
  await server.ens.tick(now);
  assert.equal(writer.broadcasts.length, broadcasts + 1, 'the same signed bytes are broadcast again');
  now += 600_000;
  await server.ens.tick(now);
  const erinJobs = await q(`select status, error, records_json from sharkbluff.ens_jobs where name = 'erin.sharkbluff.eth' order by id`);
  assert.deepEqual(erinJobs.map((j) => [j.status, j.error]), [['failed', 'not mined'], ['sent', null]], 'given up, queued again and re-sent');
  assert.deepEqual(erinJobs[1].records_json, erin.records, 'with the same records');
  assert.notEqual(writer.prepared.at(-1)!.hash, erin.hash, 'as a new transaction');
});

test('backfill queues players who joined before ENS writes; no response exposes a key', async () => {
  const p = await insertPlayer(db.pool, {
    handle: 'frank',
    kind: 'human',
    publicKey: 'ab'.repeat(32),
    encKey: 'sealed',
    ensName: 'frank.sharkbluff.eth',
    sessionHash: null,
    joinRequestId: null,
    startTinybars: 0n,
  });
  await markPlayerReady(db.pool, p.id, '0.0.777');
  assert.equal(await server.ens.backfill(), 1);
  assert.equal(await server.ens.backfill(), 0);
  const disabled = new EnsService({ ...server.deps }, null, BASE);
  assert.equal(disabled.enabled, false);
  assert.deepEqual(await disabled.stateOf('nobody.sharkbluff.eth'), { status: 'not-configured', txUrl: null });
  for (const body of bodies) assert.doesNotMatch(body, /ENS_OWNER|PRIVATE_KEY|privateKey|raw_tx|0xsigned/);
});
