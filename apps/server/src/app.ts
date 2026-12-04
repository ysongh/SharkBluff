import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { HttpError } from './lib/util.ts';
import { errorText } from './game/deps.ts';

export interface AppOptions {
  pool: Pool;
  chainConfigured: boolean;
  trustProxy: boolean;
  /** Origin allowed to POST (PUBLIC_BASE_URL); local origins are also allowed outside production. */
  publicBaseUrl: string | null;
  production: boolean;
  logLevel?: string;
}

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * The Fastify instance with health, error handling and CSRF defenses. Game
 * routes are registered separately (routes/), once the services exist.
 */
export function createApp(opts: AppOptions): FastifyInstance {
  const app = Fastify({
    trustProxy: opts.trustProxy,
    bodyLimit: 16 * 1024,
    logger: {
      level: opts.logLevel ?? process.env.LOG_LEVEL ?? 'info',
      // Defense in depth: never log cookies, auth headers or response cookies.
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    },
  });

  const allowedOrigin = opts.publicBaseUrl ? new URL(opts.publicBaseUrl).origin : null;
  app.addHook('onRequest', async (req) => {
    if (req.method !== 'POST') return;
    const origin = req.headers.origin;
    if (!origin) return; // not a browser cross-site request (curl, server-to-server)
    if (origin === allowedOrigin) return;
    if (!opts.production && LOCAL_ORIGIN.test(origin)) return;
    throw new HttpError(403, 'bad_origin', 'Requests must come from the Shark Bluff site.');
  });

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    if (typeof err.statusCode === 'number' && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: 'bad_request', message: 'Malformed request.' });
    }
    req.log.error({ err: errorText(err) }, 'unhandled error');
    return reply.code(500).send({ error: 'internal', message: 'Something went wrong. Please try again.' });
  });

  app.get('/api/health', async () => {
    const chain = opts.chainConfigured ? ('configured' as const) : ('not-configured' as const);
    try {
      await opts.pool.query('select 1');
      return { ok: true, db: 'up' as const, chain };
    } catch {
      return { ok: false, db: 'down' as const, chain };
    }
  });

  return app;
}
