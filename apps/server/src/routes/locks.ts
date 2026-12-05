import type { FastifyInstance } from 'fastify';
import { bodyObject, requireViewer, type RouteServices } from './context.ts';

/**
 * POST /api/lock {tier: 'S'|'M'|'L'} (PRP §4.5, §9): freezes the player's DIAM
 * on Hedera and schedules the unfreeze at the lock end.
 */
export function registerLockRoutes(app: FastifyInstance, s: RouteServices): void {
  app.post('/api/lock', async (req, reply) => {
    const viewer = await requireViewer(s, req);
    const outcome = await s.locks.lock(viewer, bodyObject(req.body));
    return reply.code(outcome.httpStatus).send(outcome.body);
  });
}
