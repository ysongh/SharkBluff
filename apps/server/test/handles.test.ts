import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkHandle } from '../src/handles.ts';

test('handles are ENS-normalized (ENSIP-15) single labels', () => {
  assert.deepEqual(checkHandle('Alice'), { ok: true, handle: 'alice' });
  assert.deepEqual(checkHandle('  Diamond-Hands  '), { ok: true, handle: 'diamond-hands' });
  assert.deepEqual(checkHandle('ÉLAN'), { ok: true, handle: 'élan' });
  assert.deepEqual(checkHandle('shark99'), { ok: true, handle: 'shark99' });
});

test('invalid handles are rejected with a reason', () => {
  for (const bad of ['', '   ', 'a.b', 'x', 'a'.repeat(21), 'has space', 'semi;colon']) {
    const result = checkHandle(bad);
    assert.equal(result.ok, false, `should reject '${bad}'`);
    if (!result.ok) assert.ok(result.reason.length > 0);
  }
});

test('system names and the bot namespace are reserved, also after normalization', () => {
  for (const reserved of ['shark', 'SHARK', 'house', 'Pot', 'admin', 'operator', 'bot-paper', 'BOT-x']) {
    const result = checkHandle(reserved);
    assert.equal(result.ok, false, `should reserve '${reserved}'`);
    if (!result.ok) assert.match(result.reason, /reserved/);
  }
});
