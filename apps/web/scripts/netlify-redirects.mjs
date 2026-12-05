// Netlify build step: proxies /api to the game server so the session cookie stays
// first-party (PRP §8). API_ORIGIN is the server's https origin, set in the Netlify
// site's environment, e.g. https://sharkbluff-server.up.railway.app. The rule goes
// to dist/_redirects, which Netlify applies before the SPA fallback in netlify.toml.
import { writeFileSync } from 'node:fs';

const origin = (process.env.API_ORIGIN ?? '').replace(/\/+$/, '');
let url;
try {
  url = new URL(origin);
} catch {
  url = null;
}
if (!url || url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) {
  console.error('API_ORIGIN must be the https origin of the game server, for example https://sharkbluff-server.up.railway.app');
  process.exit(1);
}
writeFileSync(new URL('../dist/_redirects', import.meta.url), `/api/*  ${url.origin}/api/:splat  200!\n`);
console.log(`dist/_redirects: /api/* -> ${url.origin}/api/:splat (proxy)`);
