import type { FastifyInstance } from 'fastify';
import { bodyObject, requireViewer, type RouteServices } from './context.ts';

/**
 * POST /api/buy  {hbar, requestId?}
 * POST /api/sell {tokens, dryRun?, requestId?}  (dryRun returns the forfeit + tax preview)
 */
export function registerTradeRoutes(app: FastifyInstance, s: RouteServices): void {
  app.post('/api/buy', async (req, reply) => {
    const viewer = await requireViewer(s, req);
    const outcome = await s.trades.buy(viewer, bodyObject(req.body));
    return reply.code(outcome.httpStatus).send(outcome.body);
  });

  app.post('/api/sell', async (req, reply) => {
    const viewer = await requireViewer(s, req);
    const outcome = await s.trades.sell(viewer, bodyObject(req.body));
    if ('dryRun' in outcome) return reply.code(200).send(outcome);
    return reply.code(outcome.httpStatus).send(outcome.body);
  });
}
