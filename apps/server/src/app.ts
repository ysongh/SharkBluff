import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

export interface AppDeps {
  pool: Pool | null;
}

/**
 * Phase 0 scaffold: only a health route. Game routes (join, state, SSE, ...)
 * arrive in Phase 1. Fastify owns sessions, game logic, signing, bots and SSE.
 */
export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // Defense in depth: never log cookies, auth headers or bodies with secrets.
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    },
  });

  app.get('/api/health', async () => {
    if (!deps.pool) return { ok: true, db: 'not-configured' as const };
    try {
      await deps.pool.query('select 1');
      return { ok: true, db: 'up' as const };
    } catch {
      return { ok: false, db: 'down' as const };
    }
  });

  return app;
}
