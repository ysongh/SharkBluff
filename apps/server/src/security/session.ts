import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Player sessions (PRP §8): a random token in an httpOnly cookie. Only its
 * sha256 is stored (players.session_hash), so a database leak yields no session.
 */
export const SESSION_COOKIE = 'sb_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 3600;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const hashToken = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');

export function newSessionToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name && !cookies.has(name)) cookies.set(name, value);
  }
  return cookies;
}

/** The session token from a Cookie header, if it is well-formed. */
export function sessionTokenFrom(header: string | undefined): string | null {
  const token = parseCookies(header).get(SESSION_COOKIE);
  return token && TOKEN.test(token) ? token : null;
}

/**
 * httpOnly always; Secure when the public site is HTTPS (production); SameSite
 * Lax because the web app reaches /api same-origin (Vite proxy in dev, a
 * Netlify proxy in deployment).
 */
export function sessionCookie(token: string, opts: { secure: boolean }): string {
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_MAX_AGE_SECONDS}`];
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

/** Constant-time comparison of two secrets of any length. */
export function secretsEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}
