// setup.ts persists each new private key with updateEnvLocal BEFORE creating the
// account (write-ahead), so this writer must be correct. Uses a temp file only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { updateEnvLocal } from './env.ts';

const tempFile = () => path.join(mkdtempSync(path.join(tmpdir(), 'sb-env-')), '.env.local');

test('replaces keys in place, keeps other lines, appends new keys, mode 0600', () => {
  const file = tempFile();
  writeFileSync(file, '# comment\nSB_TEST_A=old\nSB_TEST_KEEP=1\n\n');
  updateEnvLocal({ SB_TEST_A: 'new', SB_TEST_B: '302e020100300506032b657004220420abcd' }, file);
  const text = readFileSync(file, 'utf8');
  assert.equal(text, '# comment\nSB_TEST_A=new\nSB_TEST_KEEP=1\nSB_TEST_B=302e020100300506032b657004220420abcd\n');
  assert.deepEqual({ ...parseEnv(text) }, {
    SB_TEST_A: 'new',
    SB_TEST_KEEP: '1',
    SB_TEST_B: '302e020100300506032b657004220420abcd',
  });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(process.env.SB_TEST_B, '302e020100300506032b657004220420abcd');
});

test('creates the file when absent', () => {
  const file = tempFile();
  updateEnvLocal({ SB_TEST_C: '0.0.1234' }, file);
  assert.equal(readFileSync(file, 'utf8'), 'SB_TEST_C=0.0.1234\n');
});

test('refuses values that would not survive dotenv parsing, without writing', () => {
  const file = tempFile();
  writeFileSync(file, 'SB_TEST_D=1\n');
  for (const bad of ['a b', 'a#b', 'a"b', "a'b", 'a\\b']) {
    assert.throws(() => updateEnvLocal({ SB_TEST_D: bad }, file), /unexpected characters/);
  }
  assert.throws(() => updateEnvLocal({ 'bad-key': 'x' }, file), /unexpected characters/);
  assert.equal(readFileSync(file, 'utf8'), 'SB_TEST_D=1\n');
});
