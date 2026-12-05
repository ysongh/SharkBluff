import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../lib/util.ts';
import { secretsEqual } from '../security/session.ts';
import { bodyObject, type RouteServices } from './context.ts';

const RoundStart = z.object({ seconds: z.number().int().min(30).max(7 * 86_400).optional() });
const BotsBody = z.object({ count: z.number().int().min(1).max(20).optional() });

function requireAdmin(s: RouteServices, req: FastifyRequest): void {
  if (!s.adminToken) throw new HttpError(503, 'admin_disabled', 'Admin routes are disabled: ADMIN_TOKEN is not set.');
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || !secretsEqual(token, s.adminToken)) throw new HttpError(401, 'unauthorized', 'Admin token required.');
}

/** POST /api/admin/round/start {seconds?}, /round/end and /bots {count?} (ADMIN_TOKEN). */
export function registerAdminRoutes(app: FastifyInstance, s: RouteServices): void {
  app.post('/api/admin/round/start', async (req) => {
    requireAdmin(s, req);
    const parsed = RoundStart.safeParse(bodyObject(req.body));
    if (!parsed.success) throw new HttpError(400, 'bad_request', 'seconds must be an integer from 30 to 604800.');
    const round = await s.rounds.start(parsed.data.seconds ?? s.defaultRoundSeconds);
    return { round: s.rounds.info(round) };
  });

  app.post('/api/admin/round/end', async (req) => {
    requireAdmin(s, req);
    return { round: s.rounds.info(await s.rounds.end()) };
  });

  // PRP §4.10: custodial bot players, each funded with START_HBAR like a person.
  app.post('/api/admin/bots', async (req) => {
    requireAdmin(s, req);
    const parsed = BotsBody.safeParse(bodyObject(req.body));
    if (!parsed.success) throw new HttpError(400, 'bad_request', 'count must be an integer from 1 to 20.');
    const bots = await s.bots.create(parsed.data.count ?? Math.max(1, Math.min(20, s.defaultBotCount)));
    return { bots: bots.map((b) => ({ playerId: b.id.toString(), handle: b.handle, status: b.status, accountId: b.account_id })) };
  });
}
