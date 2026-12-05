// PRP §12 `pnpm e2e`: one fast round with bots on Hedera testnet, driven
// through the REAL server (routes, services, Postgres via DATABASE_URL,
// HederaGateway) with its production loops running: the game clock, the
// Shark, the bots, recovery and the mirror reconciliation. A player joins,
// buys, takes an S lock (freeze + scheduled unfreeze), and sells tax-free in
// the cash-out window. With ENS writes configured it also waits for the round's
// ENS records and reads one back live; with SHARK_MODE=llm the Shark decides with
// the configured LLM. Prints PASS/FAIL/BLOCKED, every transaction ID the run
// created (each with a Hashscan or Etherscan link) and a summary. It creates real
// players and bots and keeps them (data is never deleted).
//   E2E_ROUND_SECONDS (default 180), E2E_BOTS (default 4: each costs START_HBAR).
import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  payoutHash,
  payoutLinesMatchSplit,
  sha256Hex,
  verifyPlanReveal,
  verifySnapshotReveal,
  type PayoutLine,
  type VerifyResponse,
} from '@shark-bluff/core';
import { ensPublicClient, etherscanTx, readText } from '@shark-bluff/ens';
import { HederaGateway } from '@shark-bluff/server/chain';
import { SepoliaEnsWriter } from '@shark-bluff/server/ens';
import { ConfigError, parseServerConfig } from '@shark-bluff/server/config';
import { MIGRATIONS_DIR, createPool, migrationStatus, readMigrations } from '@shark-bluff/server/db';
import { assembleServer } from '@shark-bluff/server/server';
import { createBrain } from '@shark-bluff/server/llm';
import { loadEnvLocal } from './lib/env.ts';
import { Spike, sleep } from './spikes/harness.ts';

const spike = new Spike('E2E', 'a fast round with bots on testnet through the real server');
await spike.run(async (s: Spike) => {
  loadEnvLocal();
  let config;
  try {
    config = parseServerConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) s.blocked(err.message);
    throw err;
  }
  if (!config.hedera.ok) return s.blocked(config.hedera.reason);
  const roundSeconds = Number(process.env.E2E_ROUND_SECONDS ?? 180);
  const botCount = Number(process.env.E2E_BOTS ?? 4);

  const pool = createPool(config.db);
  const chain = new HederaGateway(config.hedera.config);
  try {
    const migrations = await migrationStatus(pool, readMigrations(MIGRATIONS_DIR));
    if (migrations.pending.length > 0 || migrations.problems.length > 0) s.blocked('migrations are not applied: run `pnpm db:migrate`');
    const { rows: mark } = await pool.query<{ id: bigint | null }>('select max(id) as id from sharkbluff.chain_ops');
    const firstOp = (mark[0]?.id ?? 0n) + 1n;
    const startedAt = Date.now();

    const server = await assembleServer({
      pool,
      game: { ...config.game, roundSeconds },
      chain,
      chainProblem: null,
      encryptionKey: config.encryptionKey,
      adminToken: config.adminToken,
      publicBaseUrl: config.publicBaseUrl,
      production: false,
      trustProxy: false,
      joinLimits: { perIp: 100, global: 100, windowMs: 60_000 },
      ensParentName: config.ensParentName,
      brain: config.llm ? createBrain(config.llm) : null,
      ensWriter: config.ensWrites ? new SepoliaEnsWriter(config.ensWrites) : null,
      logLevel: 'warn',
    });
    s.log(`the Shark runs in ${config.llm ? `llm mode (${config.llm.provider}, ${config.llm.model})` : 'scripted mode'}; ENS writes ${config.ensWrites ? 'on' : 'off'}`);
    let roundId: string | null = null;
    try {
      // A getter: the rounds service changes `current` as the clock runs (TS would keep the narrowing below).
      const open = () => server.deps.rounds.current;
      const stillOpen = open();
      if (stillOpen) s.blocked(`round ${stillOpen.id} is still open (live or cash-out); wait for it to end`);
      server.startLoops();

      // 1) Bots (PRP §4.10) and one player, funded like people.
      const existing = (await pool.query(`select count(*)::int as n from sharkbluff.players where kind = 'bot'`)).rows[0].n as number;
      if (existing < botCount) await server.bots.create(botCount - existing);
      s.log(`bots: ${Math.max(existing, botCount)} (created ${Math.max(0, botCount - existing)})`);
      const handle = `e2e-${Date.now().toString(36)}`;
      const join = await server.app.inject({ method: 'POST', url: '/api/join', payload: { handle, requestId: randomUUID() } });
      const joined = join.json();
      s.check('a player joins with a funded custodial account', join.statusCode === 200 && joined.status === 'ready', joined.player?.accountId ?? joined.message);
      if (join.statusCode !== 200) return 'join failed';
      const headers = { cookie: `sb_session=${/sb_session=([^;]+)/.exec(String(join.headers['set-cookie']))?.[1]}` };
      const buy = await server.app.inject({ method: 'POST', url: '/api/buy', headers, payload: { hbar: '2', requestId: randomUUID() } });
      s.check('the player buys DIAM', buy.statusCode === 200, `${buy.json().diam ?? buy.json().message} DIAM`);

      // 2) The round: the clock ends it, settles it, opens and closes the cash-out window.
      const round = await server.deps.rounds.start(roundSeconds);
      roundId = round.id.toString();
      s.log(`round ${roundId} started: ${roundSeconds}s, then a ${config.game.cashoutSeconds}s cash-out window`);

      // 3) An S lock: freeze + long-term scheduled unfreeze (VERIFY S2).
      await sleep(2_000);
      const lock = await server.app.inject({ method: 'POST', url: '/api/lock', headers, payload: { tier: 'S' } });
      const locked = lock.json();
      s.check('an S lock freezes the player on Hedera', lock.statusCode === 200, locked.freezeTxId ?? locked.message);
      s.observe('the unfreeze is scheduled on Hedera (S2)', locked.unlockMode === 'scheduled', locked.scheduleUrl ?? 'server-timer fallback');
      if (locked.scheduleUrl) s.link('schedule', locked.scheduleUrl);

      // 4) Wait for the cash-out window, then sell tax-free inside it.
      const deadline = Date.now() + (roundSeconds + config.game.cashoutSeconds + 240) * 1000;
      let sold = false;
      for (;;) {
        await sleep(3_000);
        const current = open();
        const ends = current?.cashout_ends_ms != null ? Number(current.cashout_ends_ms) : null;
        if (!sold && current?.status === 'cashout' && server.deps.market.taxWaived && ends != null && Date.now() < ends - 10_000) {
          const sell = await server.app.inject({ method: 'POST', url: '/api/sell', headers, payload: { tokens: '1', requestId: randomUUID() } });
          s.check('a sell in the cash-out window pays no exit tax', sell.statusCode === 200 && sell.json().taxDiam === '0', `${sell.statusCode} tax ${sell.json().taxDiam ?? sell.json().message}`);
          sold = true;
        }
        if (!current || current.id.toString() !== roundId) break;
        if (Date.now() > deadline) {
          s.check('the round settles and closes in time', false, `still ${current.status} at the deadline`);
          break;
        }
      }
      s.check('the player sold during the cash-out window', sold);

      // 5) What the round left on the ledger and on HCS.
      const ledger = async (kind: string) =>
        (await pool.query(`select count(*)::int as n from sharkbluff.ledger where kind = $1 and json->>'roundId' = $2`, [kind, roundId])).rows[0].n as number;
      s.check('the exit tax was waived and restored', (await ledger('fee_waive')) === 1 && (await ledger('fee_restore')) === 1);
      const unlock = (await pool.query(`select json->>'mode' as mode from sharkbluff.ledger where kind = 'unlock' and player_id = $1`, [joined.player.playerId])).rows[0];
      s.check('the lock ended with a confirmed unfreeze', unlock != null, unlock?.mode ?? 'none');
      s.observe('the network ran the scheduled unfreeze (S2)', unlock?.mode === 'scheduled', unlock?.mode ?? 'none');
      const payouts = (await pool.query(`select status, count(*)::int as n from sharkbluff.payouts where round_id = $1 group by status`, [roundId])).rows;
      s.log(`payouts: ${payouts.map((p) => `${p.n} ${p.status}`).join(', ') || 'none (empty pot)'}`);
      s.check('every payout transfer succeeded', !payouts.some((p) => p.status === 'failed' || p.status === 'pending'));

      // 6) The Verify data recomputes (the same checks the Verify page runs in the browser).
      const verify = (await server.app.inject({ method: 'GET', url: `/api/rounds/${roundId}/verify` })).json() as VerifyResponse;
      s.check('the snapshot reveal hashes to the commit', verify.snapshot.reveal != null && verifySnapshotReveal(verify.snapshot.commit!, verify.snapshot.reveal));
      s.check('every Shark plan reveal hashes to its commit', verify.plans.every((p) => p.reveal != null && verifyPlanReveal(p.commit, p.reveal)), `${verify.plans.length} plans`);
      const lines = verify.payouts.lines.map((l): PayoutLine => [l.playerId, l.accountId, l.pointsMp, l.units]);
      const pot = BigInt(verify.payouts.potUnits ?? '0');
      s.check('the payout list hashes to round_end and splits the pot pro rata', payoutHash({ roundId, potUnits: pot, lines }) === verify.payouts.hash && payoutLinesMatchSplit(pot, lines));
      const end = verify.messages.find((m) => m.type === 'round_end');
      s.check('round_end is on HCS', end != null, end ? `seq ${end.seq}` : 'missing');
      s.log(`round_end: ${end ? canonicalJson(end.json) : '—'}`);
      s.log(`HCS messages this round: ${verify.messages.length} (sha256 of the log ${sha256Hex(canonicalJson(verify.messages.map((m) => m.json))).slice(0, 16)}…)`);
      if (verify.topicUrl) s.link('topic', verify.topicUrl);

      // 7) ENS (PRP §7): the player's profile and the round's stats reach Sepolia, and read back live.
      if (config.ensWrites) {
        const ensDeadline = Date.now() + 300_000;
        let open = 1;
        while (open > 0 && Date.now() < ensDeadline) {
          await sleep(5_000);
          open = (await pool.query(`select count(*)::int as n from sharkbluff.ens_jobs where status in ('pending', 'sent')`)).rows[0].n;
        }
        s.check('ENS record writes drained (one multicall per name)', open === 0, `${open} still open`);
        const name = joined.player.ens.name as string;
        const played = await readText(ensPublicClient(config.ensWrites.rpcUrl), name, 'com.sharkbluff.rounds_played');
        s.check(`${name} reads back rounds_played live`, played != null && Number(played) >= 1, `got ${JSON.stringify(played)}`);
      }
      return `round ${roundId}: pot ${verify.payouts.potUnits ?? 0} units to ${lines.length} players`;
    } finally {
      await server.close();
      // Every transaction this run created, plus the unfreezes the network ran from schedules.
      const { rows: ops } = await pool.query<{ kind: string; status: string; tx_id: string }>(
        'select kind, status, tx_id from sharkbluff.chain_ops where id >= $1 order by id',
        [firstOp],
      );
      for (const op of ops) s.tx(op.kind, { txId: op.tx_id, status: op.status, stage: 'consensus' });
      const { rows: scheduled } = await pool.query<{ tx_id: string }>(
        `select tx_id from sharkbluff.ledger where kind = 'unlock' and tx_id like '%?scheduled' and json->>'mode' = 'scheduled' and ts_ms >= $1`,
        [startedAt],
      );
      for (const row of scheduled) s.tx('scheduled unfreeze (run by the network)', { txId: row.tx_id, status: 'SUCCESS', stage: 'consensus' });
      const { rows: ensTxs } = await pool.query<{ name: string; status: string; tx_hash: string }>(
        `select name, status, tx_hash from sharkbluff.ens_jobs where tx_hash is not null and updated_ms >= $1 order by id`,
        [startedAt],
      );
      for (const row of ensTxs) s.external(`ENS records for ${row.name}`, row.tx_hash, row.status, etherscanTx(row.tx_hash as `0x${string}`));
    }
  } finally {
    chain.close();
    await pool.end();
  }
});
