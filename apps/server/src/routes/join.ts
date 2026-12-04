import type { FastifyInstance } from 'fastify';
import { sessionCookie, sessionTokenFrom } from '../security/session.ts';
import type { RouteServices } from './context.ts';

/** POST /api/join {handle, requestId?} -> 200 ready | 202 pending (+ session cookie). */
export function registerJoinRoutes(app: FastifyInstance, s: RouteServices): void {
  app.post('/api/join', async (req, reply) => {
    const outcome = await s.join.join({
      body: req.body,
      ip: req.ip,
      sessionToken: sessionTokenFrom(req.headers.cookie),
    });
    if (outcome.sessionToken) reply.header('set-cookie', sessionCookie(outcome.sessionToken, { secure: s.secureCookies }));
    return reply.code(outcome.httpStatus).send(outcome.body);
  });
}
