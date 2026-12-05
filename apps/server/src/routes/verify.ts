import type { FastifyInstance } from 'fastify';
import type { RouteServices } from './context.ts';

/** GET /api/rounds/:id/verify (PRP §9): commits, reveals, HCS messages and payouts. Public, like the topic itself. */
export function registerVerifyRoutes(app: FastifyInstance, s: RouteServices): void {
  app.get<{ Params: { id: string } }>('/api/rounds/:id/verify', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return s.verify(req.params.id);
  });
}
