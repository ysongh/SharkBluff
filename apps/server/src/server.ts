/**
 * Wires the game services and routes onto one Fastify instance. Used by the
 * real entry point (index.ts) and by the integration tests, so tests exercise
 * exactly the production wiring. Background loops start only via startLoops().
 */
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createApp } from './app.ts';
import { BotRunner } from './bots/runner.ts';
import type { ChainGateway } from './chain/gateway.ts';
import { HcsLog } from './chain/hcsLog.ts';
import type { GameConfig } from './config.ts';
import { GameBus } from './game/bus.ts';
import { GameClock } from './game/clock.ts';
import { Crashes } from './game/crashes.ts';
import { errorText, type GameDeps } from './game/deps.ts';
import { JoinService } from './game/join.ts';
import { LockService } from './game/locks.ts';
import { Market } from './game/market.ts';
import { Reconciler } from './game/reconcile.ts';
import { Recovery } from './game/recovery.ts';
import { Rounds } from './game/rounds.ts';
import { Settlement } from './game/settlement.ts';
import { Snapshots } from './game/snapshots.ts';
import { StateService } from './game/state.ts';
import { TradeService } from './game/trading.ts';
import { buildVerify } from './game/verify.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import type { RouteServices } from './routes/context.ts';
import { registerJoinRoutes } from './routes/join.ts';
import { registerLockRoutes } from './routes/locks.ts';
import { registerOfferRoutes } from './routes/offers.ts';
import { registerStateRoutes } from './routes/state.ts';
import { registerTradeRoutes } from './routes/trade.ts';
import { registerVerifyRoutes } from './routes/verify.ts';
import { KeyBox } from './security/crypto.ts';
import { SharkInventory } from './shark/inventory.ts';
import { SharkService } from './shark/service.ts';

export interface ServerOptions {
  pool: Pool;
  game: GameConfig;
  chain: ChainGateway | null;
  chainProblem: string | null;
  encryptionKey: string | null;
  adminToken: string | null;
  publicBaseUrl: string | null;
  production: boolean;
  trustProxy: boolean;
  joinLimits: { perIp: number; global: number; windowMs: number };
  ensParentName: string | null;
  now?: () => number;
  logLevel?: string;
}

export interface ServerParts {
  app: FastifyInstance;
  deps: GameDeps;
  join: JoinService;
  trades: TradeService;
  state: StateService;
  recovery: Recovery;
  snapshots: Snapshots;
  crashes: Crashes;
  shark: SharkService;
  locks: LockService;
  settlement: Settlement;
  reconciler: Reconciler;
  bots: BotRunner;
  clock: GameClock;
  /** Production only: the game clock and the lock keeper (1 s), the Shark, the bots, recovery and the mirror reconciliation. */
  startLoops(): void;
  close(): Promise<void>;
}

export async function assembleServer(o: ServerOptions): Promise<ServerParts> {
  const now = o.now ?? Date.now;
  const app = createApp({
    pool: o.pool,
    chainConfigured: o.chain != null,
    trustProxy: o.trustProxy,
    publicBaseUrl: o.publicBaseUrl,
    production: o.production,
    ...(o.logLevel ? { logLevel: o.logLevel } : {}),
  });
  const bus = new GameBus();
  const market = new Market(o.game);
  const rounds = new Rounds(o.pool, o.game, bus, now, app.log);
  const inventory = new SharkInventory();
  const deps: GameDeps = {
    pool: o.pool,
    game: o.game,
    chain: o.chain,
    chainProblem: o.chainProblem,
    keybox: o.encryptionKey ? new KeyBox(o.encryptionKey) : null,
    bus,
    market,
    rounds,
    shark: inventory,
    ensParentName: o.ensParentName,
    now,
    log: app.log,
  };
  await rounds.load();
  const loaded = await market.load(o.pool, o.chain, now());
  inventory.units = loaded.sharkUnits ?? 0n;

  const hcs = new HcsLog(deps);
  const state = new StateService(deps);
  const join = new JoinService(deps, state, o.joinLimits);
  const trades = new TradeService(deps);
  // Round hooks run in registration order. Start: snapshot commit, then Shark
  // funding. End: snapshot reveal, crash close, the Shark's result, early
  // unfreezes, then the Settlement (final points, payouts, fee waiver).
  const snapshots = new Snapshots(deps, hcs);
  const crashes = new Crashes(deps, hcs);
  await crashes.load();
  const shark = new SharkService(deps, hcs, trades);
  await shark.load();
  const locks = new LockService(deps, trades, hcs);
  const settlement = new Settlement(deps, trades, hcs);
  settlement.load();
  const reconciler = new Reconciler(deps, trades);
  state.sources = { snapshots, crashes, shark };
  const bots = new BotRunner(deps, trades, join, locks);
  const recovery = new Recovery(deps, join, trades, hcs, shark, locks, settlement);
  const clock = new GameClock(
    [
      ['snapshots', (t) => snapshots.tick(t)],
      ['crashes', (t) => crashes.tick(t)],
      ['rounds', (t) => rounds.tick(t)],
      ['settlement', (t) => settlement.run(t)],
    ],
    app.log,
  );
  if (o.game.sharkMode === 'llm') app.log.warn('SHARK_MODE=llm arrives in Phase 4; the Shark runs in scripted mode');

  const services: RouteServices = {
    pool: o.pool,
    join,
    trades,
    state,
    rounds,
    bus,
    bots,
    locks,
    verify: (roundId) => buildVerify(deps, state, roundId),
    defaultRoundSeconds: o.game.roundSeconds,
    defaultBotCount: o.game.botCount,
    adminToken: o.adminToken,
    secureCookies: o.production || (o.publicBaseUrl?.startsWith('https:') ?? false),
  };
  registerJoinRoutes(app, services);
  registerStateRoutes(app, services);
  registerTradeRoutes(app, services);
  registerOfferRoutes(app, services);
  registerLockRoutes(app, services);
  registerVerifyRoutes(app, services);
  registerAdminRoutes(app, services);

  const timers: NodeJS.Timeout[] = [];
  const every = (ms: number, fn: () => Promise<unknown>) => {
    const timer = setInterval(() => {
      fn().catch((err) => app.log.error({ err: errorText(err) }, 'loop failed'));
    }, ms);
    timer.unref();
    timers.push(timer);
  };

  return {
    app,
    deps,
    join,
    trades,
    state,
    recovery,
    snapshots,
    crashes,
    shark,
    locks,
    settlement,
    reconciler,
    bots,
    clock,
    startLoops() {
      every(1_000, () => clock.tick(now()));
      // Lock ends: confirms scheduled unfreezes, or unfreezes itself (PRP §4.5 fallback).
      every(1_000, () => locks.tick(now()));
      every(o.game.sharkTickSeconds * 1000, () => shark.tick(now()));
      every(o.game.botTickSeconds * 1000, () => bots.tick());
      // PRP §5: every 10 s, compare player balances with the mirror node.
      every(10_000, () => reconciler.runOnce(now()));
      recovery.start();
      void recovery.runOnce();
    },
    async close() {
      for (const timer of timers) clearInterval(timer);
      recovery.stop();
      rounds.close();
      await crashes.settled();
      await app.close();
    },
  };
}
