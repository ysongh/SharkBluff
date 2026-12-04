import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { KeyBox, playerKeyAad } from '../src/security/crypto.ts';
import {
  SESSION_COOKIE,
  hashToken,
  newSessionToken,
  parseCookies,
  secretsEqual,
  sessionCookie,
  sessionTokenFrom,
} from '../src/security/session.ts';

const KEY = randomBytes(32).toString('hex');
// A fake DER-shaped key, assembled at runtime so secret scanners never see a key-like literal.
const SECRET = ['302e0201', '00300506032b657004220420', 'a1'.repeat(32)].join('');
const AAD = playerKeyAad('ab'.repeat(32));

test('AES-256-GCM: seal/open round-trips and the ciphertext reveals nothing', () => {
  const box = new KeyBox(KEY);
  const sealed = box.seal(SECRET, AAD);
  assert.match(sealed, /^v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$/);
  assert.ok(!sealed.includes(SECRET) && !sealed.includes('a1a1a1'));
  assert.equal(box.open(sealed, AAD), SECRET);
  // A fresh IV every time.
  assert.notEqual(box.seal(SECRET, AAD), sealed);
});

test('AES-256-GCM: wrong key, wrong AAD (another row) or tampering all fail without leaking', () => {
  const box = new KeyBox(KEY);
  const sealed = box.seal(SECRET, AAD);
  const noLeak = (err: unknown) => err instanceof Error && !err.message.includes(SECRET) && !err.message.includes(KEY);
  assert.throws(() => new KeyBox(randomBytes(32).toString('hex')).open(sealed, AAD), noLeak);
  assert.throws(() => box.open(sealed, playerKeyAad('cd'.repeat(32))), noLeak);
  const [v, iv, tag, ct] = sealed.split(':') as [string, string, string, string];
  const flipped = ct.slice(0, -2) + (ct.at(-2) === 'A' ? 'B' : 'A') + ct.at(-1);
  assert.throws(() => box.open([v, iv, tag, flipped].join(':'), AAD), noLeak);
  // A truncated tag must not be accepted (GCM would otherwise allow short tags).
  assert.throws(() => box.open([v, iv, tag.slice(0, 8), ct].join(':'), AAD), /unknown format/);
  assert.throws(() => box.open('v2:x:y:z', AAD), /unknown format/);
  assert.throws(() => new KeyBox('not-hex'), /64 hex/);
});

test('session tokens: 256-bit random, only the sha256 is stored', () => {
  const a = newSessionToken();
  const b = newSessionToken();
  assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a.token, b.token);
  assert.equal(a.hash, hashToken(a.token));
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.notEqual(a.hash, a.token);
});

test('session cookie: httpOnly + SameSite=Lax always, Secure in production', () => {
  const dev = sessionCookie('t'.repeat(43), { secure: false });
  assert.match(dev, new RegExp(`^${SESSION_COOKIE}=t{43}; Path=/; HttpOnly; SameSite=Lax; Max-Age=\\d+$`));
  assert.match(sessionCookie('t'.repeat(43), { secure: true }), /; Secure$/);
});

test('cookie parsing accepts only a well-formed session token', () => {
  const token = newSessionToken().token;
  assert.equal(sessionTokenFrom(`a=1; ${SESSION_COOKIE}=${token}; b=2`), token);
  assert.equal(sessionTokenFrom(`${SESSION_COOKIE}=short`), null);
  assert.equal(sessionTokenFrom(undefined), null);
  assert.equal(parseCookies('x=1; x=2').get('x'), '1');
});

test('secretsEqual compares in constant time across lengths', () => {
  assert.equal(secretsEqual('admin-token-123456', 'admin-token-123456'), true);
  assert.equal(secretsEqual('admin-token-123456', 'admin-token-12345'), false);
  assert.equal(secretsEqual('', 'x'), false);
});
