import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, detectDbMode, parseDbConfig } from '../src/config.ts';

const PASSWORD = 's3cr3t@pass/word';
const ENCODED = encodeURIComponent(PASSWORD);
const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
const readPem = () => PEM;
const SESSION_POOLER = `postgresql://postgres.abcdefghijklmnop:${ENCODED}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;

/** Every config error must name the problem without echoing the password. */
function rejectsWithoutLeaking(env: Record<string, string>, pattern: RegExp) {
  assert.throws(
    () => parseDbConfig(env, readPem),
    (err: unknown) =>
      err instanceof ConfigError &&
      pattern.test(err.message) &&
      !err.message.includes(PASSWORD) &&
      !err.message.includes(ENCODED),
  );
}

test('Supabase session pooler URL with a CA certificate: verify-full TLS, decoded credentials', () => {
  const cfg = parseDbConfig({ DATABASE_URL: SESSION_POOLER, DATABASE_CA_CERT: '/certs/ca.crt' }, readPem);
  assert.equal(cfg.mode, 'supabase-session-pooler');
  assert.equal(cfg.host, 'aws-0-eu-central-1.pooler.supabase.com');
  assert.equal(cfg.port, 5432);
  assert.equal(cfg.user, 'postgres.abcdefghijklmnop');
  assert.equal(cfg.password, PASSWORD);
  assert.equal(cfg.database, 'postgres');
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true, ca: PEM });
  assert.equal(cfg.poolMax, 5);
});

test('connection modes are detected from host and port', () => {
  assert.equal(detectDbMode('db.abcdefghijklmnop.supabase.co', 5432), 'supabase-direct');
  assert.equal(detectDbMode('aws-0-us-east-1.pooler.supabase.com', 5432), 'supabase-session-pooler');
  assert.equal(detectDbMode('aws-0-us-east-1.pooler.supabase.com', 6543), 'supabase-transaction-pooler');
  assert.equal(detectDbMode('127.0.0.1', 5432), 'local');
  assert.equal(detectDbMode('db.example.com', 5432), 'other');
});

test('Supabase without a CA certificate is refused', () => {
  rejectsWithoutLeaking({ DATABASE_URL: SESSION_POOLER }, /DATABASE_CA_CERT is required/);
});

test('TLS can only be disabled for a local database', () => {
  rejectsWithoutLeaking({ DATABASE_URL: SESSION_POOLER, DATABASE_SSL: 'disable' }, /only allowed for a local/);
  const local = parseDbConfig({
    DATABASE_URL: `postgresql://postgres:${ENCODED}@127.0.0.1:5433/sb_test`,
    DATABASE_SSL: 'disable',
  });
  assert.equal(local.ssl, false);
  assert.equal(local.database, 'sb_test');
});

test('TLS options in the URL are refused (pg would let them override ours)', () => {
  rejectsWithoutLeaking({ DATABASE_URL: `${SESSION_POOLER}?sslmode=require`, DATABASE_CA_CERT: '/x' }, /query parameters/);
});

test('malformed or missing DATABASE_URL is refused without echoing it', () => {
  rejectsWithoutLeaking({ DATABASE_URL: `mysql://root:${ENCODED}@localhost/db` }, /postgresql:\/\//);
  rejectsWithoutLeaking({ DATABASE_URL: `not a url ${PASSWORD}` }, /not a valid URL/);
  rejectsWithoutLeaking({}, /DATABASE_URL/);
  rejectsWithoutLeaking({ DATABASE_URL: SESSION_POOLER, DATABASE_CA_CERT: '/x', DATABASE_POOL_MAX: '0' }, /DATABASE_POOL_MAX/);
});

test('an unreadable or non-PEM CA file is refused', () => {
  assert.throws(
    () => parseDbConfig({ DATABASE_URL: SESSION_POOLER, DATABASE_CA_CERT: '/missing' }, () => {
      throw new Error('ENOENT');
    }),
    /not readable/,
  );
  assert.throws(
    () => parseDbConfig({ DATABASE_URL: SESSION_POOLER, DATABASE_CA_CERT: '/x' }, () => 'hello'),
    /not a PEM certificate/,
  );
});

test('DATABASE_CA_CERT may hold the PEM itself (hosts without secret files), with or without escaped newlines', () => {
  const reads: string[] = [];
  const noFiles = (path: string) => {
    reads.push(path);
    throw new Error('no file system');
  };
  const direct = parseDbConfig({ DATABASE_URL: SESSION_POOLER, DATABASE_CA_CERT: PEM }, noFiles);
  assert.deepEqual(direct.ssl, { rejectUnauthorized: true, ca: PEM });
  const escaped = parseDbConfig({ DATABASE_URL: SESSION_POOLER, DATABASE_CA_CERT: PEM.replace(/\n/g, '\\n') }, noFiles);
  assert.deepEqual(escaped.ssl, { rejectUnauthorized: true, ca: PEM });
  assert.deepEqual(reads, [], 'no file was read');
});
