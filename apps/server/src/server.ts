/**
 * Wires the game services and routes onto one Fastify instance. Used by the
 * real entry point (index.ts) and by the integration tests, so tests exercise
 * exactly the production wiring.
 */
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createApp } from './app.ts';
import type { ChainGateway } from './chain/gateway.ts';
import type { GameConfig } from './config.ts';
import { GameBus } from './game/bus.ts';
import type { GameDeps } from './game/deps.ts';
import { JoinService } from './game/join.ts';
import { Market } from './game/market.ts';
import { Recovery } from './game/recovery.ts';
import { Rounds } from './game/rounds.ts';
import { StateService } from './game/state.ts';
import { TradeService } from './game/trading.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import type { RouteServices } from './routes/context.ts';
import { registerJoinRoutes } from './routes/join.ts';
import { registerStateRoutes } from './routes/state.ts';
import { registerTradeRoutes } from './routes/trade.ts';
import { KeyBox } from './security/crypto.ts';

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
  const rounds = new Rounds(o.pool, o.game, bus, now);
  const deps: GameDeps = {
    pool: o.pool,
    game: o.game,
    chain: o.chain,
    chainProblem: o.chainProblem,
    keybox: o.encryptionKey ? new KeyBox(o.encryptionKey) : null,
    bus,
    market,
    rounds,
    ensParentName: o.ensParentName,
    now,
    log: app.log,
  };
  await rounds.load();
  await market.load(o.pool, o.chain, now());

  const state = new StateService(deps);
  const join = new JoinService(deps, state, o.joinLimits);
  const trades = new TradeService(deps);
  const recovery = new Recovery(deps, join, trades);
  const services: RouteServices = {
    pool: o.pool,
    join,
    trades,
    state,
    rounds,
    bus,
    defaultRoundSeconds: o.game.roundSeconds,
    adminToken: o.adminToken,
    secureCookies: o.production || (o.publicBaseUrl?.startsWith('https:') ?? false),
  };
  registerJoinRoutes(app, services);
  registerStateRoutes(app, services);
  registerTradeRoutes(app, services);
  registerAdminRoutes(app, services);

  return {
    app,
    deps,
    join,
    trades,
    state,
    recovery,
    async close() {
      recovery.stop();
      rounds.close();
      await app.close();
    },
  };
}
