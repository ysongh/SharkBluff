import type { FastifyInstance } from 'fastify';
import { errorText } from '../game/deps.ts';
import { viewerOf, type RouteServices } from './context.ts';

const HEARTBEAT_MS = 15_000;

/** GET /api/state (full state) and GET /api/stream (SSE: full state on connect, then diffs). */
export function registerStateRoutes(app: FastifyInstance, s: RouteServices): void {
  app.get('/api/state', async (req, reply) => {
    const viewer = await viewerOf(s, req);
    reply.header('cache-control', 'no-store');
    return s.state.build(viewer?.id ?? null);
  });

  app.get('/api/stream', async (req, reply) => {
    const viewer = await viewerOf(s, req);
    const viewerId = viewer?.id ?? null;
    const initial = await s.state.build(viewerId);

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Disable proxy buffering (nginx-style proxies; PRP §8).
      'x-accel-buffering': 'no',
    });
    const send = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    res.write('retry: 3000\n\n');
    send('state', initial);

    // Diffs are sent in order, one at a time.
    let queue: Promise<void> = Promise.resolve();
    const unsubscribe = s.bus.subscribe((change) => {
      queue = queue
        .then(async () => send('diff', await s.state.diff(change, viewerId)))
        .catch((err) => req.log.warn({ err: errorText(err) }, 'sse: diff failed'));
    });
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, HEARTBEAT_MS);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
}
