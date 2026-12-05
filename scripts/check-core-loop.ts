// Phase 1 testnet check: drives the REAL server (routes, services, Supabase
// Postgres via DATABASE_URL, Hedera testnet via HederaGateway) through one
// join, one buy and one sell. Prints PASS/FAIL/BLOCKED and every tx ID.
// It creates a real player (handle 'p1-…') and keeps it (data is never deleted).
import { randomUUID } from 'node:crypto';
import { HederaGateway } from '@shark-bluff/server/chain';
import { ConfigError, parseServerConfig } from '@shark-bluff/server/config';
import { MIGRATIONS_DIR, createPool, migrationStatus, readMigrations } from '@shark-bluff/server/db';
import { assembleServer } from '@shark-bluff/server/server';
import { loadEnvLocal } from './lib/env.ts';
import { Spike } from './spikes/harness.ts';

const spike = new Spike('P1', 'core loop on testnet: join, buy, sell through the real server');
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
  const hedera = config.hedera.config;

  const pool = createPool(config.db);
  const chain = new HederaGateway(hedera);
  try {
    const migrations = await migrationStatus(pool, readMigrations(MIGRATIONS_DIR));
    if (migrations.pending.length > 0 || migrations.problems.length > 0) s.blocked('migrations are not applied: run `pnpm db:migrate`');

    const server = await assembleServer({
      pool,
      game: config.game,
      chain,
      chainProblem: null,
      encryptionKey: config.encryptionKey,
      adminToken: config.adminToken,
      publicBaseUrl: config.publicBaseUrl,
      production: false,
      trustProxy: false,
      joinLimits: { perIp: 100, global: 100, windowMs: 60_000 },
      ensParentName: config.ensParentName,
      logLevel: 'warn',
    });
    try {
      // 1) Join: wall-clock time from submit to a ready, funded account (PRP §3.1 target ~10 s).
      const handle = `p1-${Date.now().toString(36)}`;
      const started = performance.now();
      const join = await server.app.inject({ method: 'POST', url: '/api/join', payload: { handle, requestId: randomUUID() } });
      const joinMs = Math.round(performance.now() - started);
      const joined = join.json();
      if (joined.player?.joinTxId) {
        s.external('join: AccountCreate funded with START_HBAR', joined.player.joinTxId, joined.status, joined.player.joinTxUrl);
      }
      s.check('join returns a ready custodial account', join.statusCode === 200 && joined.status === 'ready', `${join.statusCode} ${joined.player?.accountId ?? joined.message}`);
      s.log(`join latency: ${joinMs} ms end to end (server-measured ${joined.joinMs} ms)`);
      s.observe('join within the ~10 s target', joinMs <= 10_000, `${joinMs} ms`);
      if (join.statusCode !== 200) return 'join failed';
      const cookie = /sb_session=([^;]+)/.exec(String(join.headers['set-cookie']))?.[1];
      const headers = { cookie: `sb_session=${cookie}` };

      if (!server.deps.rounds.current) {
        await server.deps.rounds.start(config.game.roundSeconds);
        s.log(`started round ${server.deps.rounds.current!.id} so points accrue`);
      }

      // 2) Buy: one atomic transfer with both legs, signed by the player, fee paid by HOUSE.
      const buy = await server.app.inject({ method: 'POST', url: '/api/buy', headers, payload: { hbar: '1', requestId: randomUUID() } });
      const bought = buy.json();
      if (bought.txId) s.external('buy: HBAR -> DIAM atomic swap', bought.txId, String(buy.statusCode), bought.txUrl);
      s.check('buy settles', buy.statusCode === 200, `${bought.diam ?? bought.message} DIAM for ${bought.hbar ?? '?'} HBAR`);
      if (buy.statusCode !== 200) return 'buy failed';

      // 3) Sell half: the preview text, then the taxed sell; the record shows the tax POT received.
      const half = (Math.floor(Number(bought.diam) * 50) / 100).toFixed(2);
      const preview = (await server.app.inject({ method: 'POST', url: '/api/sell', headers, payload: { tokens: half, dryRun: true } })).json();
      s.check('sell preview shows the PRP §4.4 text', /^Sell now and lose [\d.]+ pts and pay [\d.]+ DIAM tax to the pot\.$/.test(preview.warning ?? ''), preview.warning);
      const sell = await server.app.inject({ method: 'POST', url: '/api/sell', headers, payload: { tokens: half, requestId: randomUUID() } });
      const sold = sell.json();
      if (sold.txId) s.external('sell: DIAM -> HBAR atomic swap with exit tax', sold.txId, String(sell.statusCode), sold.txUrl);
      s.check('sell settles', sell.statusCode === 200, `${sold.diam ?? sold.message} DIAM`);
      if (sell.statusCode === 200) {
        const { rows } = await pool.query<{ json: { taxMismatch: boolean; taxFromRecord: boolean } }>(
          `select json from sharkbluff.ledger where kind = 'sell' and tx_id = $1`,
          [sold.txId],
        );
        s.check('the record shows the predicted exit tax paid to POT (VERIFY S1, player-sent sell)', rows[0]?.json.taxFromRecord === true && rows[0]?.json.taxMismatch === false, `tax ${sold.taxDiam} DIAM, preview ${preview.taxDiam} DIAM`);
      }
      return `join ${joinMs} ms; buy and sell settled on testnet`;
    } finally {
      await server.close();
    }
  } finally {
    chain.close();
    await pool.end();
  }
});
