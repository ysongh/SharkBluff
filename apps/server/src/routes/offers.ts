import type { FastifyInstance } from 'fastify';
import { requireViewer, type RouteServices } from './context.ts';

/** POST /api/offers/:id/accept and POST /api/offers/:id/decline (PRP §9). */
export function registerOfferRoutes(app: FastifyInstance, s: RouteServices): void {
  app.post<{ Params: { id: string } }>('/api/offers/:id/accept', async (req, reply) => {
    const viewer = await requireViewer(s, req);
    const outcome = await s.trades.acceptOffer(viewer, req.params.id);
    return reply.code(outcome.httpStatus).send(outcome.body);
  });

  app.post<{ Params: { id: string } }>('/api/offers/:id/decline', async (req) => {
    const viewer = await requireViewer(s, req);
    await s.trades.declineOffer(viewer, req.params.id);
    return { ok: true };
  });
}
