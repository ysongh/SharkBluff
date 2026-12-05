import type { FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { VerifyResponse } from '@shark-bluff/core';
import type { BotRunner } from '../bots/runner.ts';
import { playerBySessionHash, type PlayerRow } from '../db/repos/players.ts';
import type { GameBus } from '../game/bus.ts';
import type { JoinService } from '../game/join.ts';
import type { LockService } from '../game/locks.ts';
import type { Rounds } from '../game/rounds.ts';
import type { StateService } from '../game/state.ts';
import type { TradeService } from '../game/trading.ts';
import { HttpError } from '../lib/util.ts';
import { hashToken, sessionTokenFrom } from '../security/session.ts';

export interface RouteServices {
  pool: Pool;
  join: JoinService;
  trades: TradeService;
  state: StateService;
  rounds: Rounds;
  bus: GameBus;
  bots: BotRunner;
  locks: LockService;
  verify: (roundId: string) => Promise<VerifyResponse>;
  defaultRoundSeconds: number;
  defaultBotCount: number;
  adminToken: string | null;
  secureCookies: boolean;
}

/** The player behind the session cookie, if any (failed joins have no session). */
export async function viewerOf(s: RouteServices, req: FastifyRequest): Promise<PlayerRow | null> {
  const token = sessionTokenFrom(req.headers.cookie);
  if (!token) return null;
  const player = await playerBySessionHash(s.pool, hashToken(token));
  return player && player.status !== 'failed' ? player : null;
}

export async function requireViewer(s: RouteServices, req: FastifyRequest): Promise<PlayerRow> {
  const viewer = await viewerOf(s, req);
  if (!viewer) throw new HttpError(401, 'not_joined', 'Join with a handle first.');
  return viewer;
}

export const bodyObject = (body: unknown): Record<string, unknown> =>
  body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
