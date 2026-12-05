import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAS, decideBot, personaOf, type BotView } from '../src/bots/personas.ts';

const HBAR = 100_000_000n;
const view = (over: Partial<BotView> = {}): BotView => ({
  units: 10_000n,
  tinybars: 15n * HBAR,
  price: 1_000_000n,
  peak60s: 1_000_000n,
  buys60s: 0,
  sells60s: 0,
  ...over,
});
const fixed = (r: number) => () => r;

test('bot handles carry their persona', () => {
  assert.equal(personaOf('bot-paper-1'), 'paper');
  assert.equal(personaOf('bot-herd-12'), 'herd');
  assert.equal(personaOf('alice'), null);
  assert.deepEqual(PERSONAS, ['paper', 'diamond', 'swing', 'herd']);
});

test('paper sells everything on any 5% dip from the last minute high', () => {
  assert.deepEqual(decideBot('paper', view({ price: 950_000n }), fixed(0.9)), { action: 'sell', units: 10_000n });
  assert.deepEqual(decideBot('paper', view({ price: 950_001n }), fixed(0.9)), { action: 'wait' });
  const move = decideBot('paper', view({ units: 0n }), fixed(0.1));
  assert.equal(move.action, 'buy');
});

test('diamond never sells, even in a crash', () => {
  for (const r of [0, 0.1, 0.5, 0.99]) {
    const move = decideBot('diamond', view({ price: 500_000n, sells60s: 50 }), fixed(r));
    assert.notEqual(move.action, 'sell');
  }
  assert.equal(decideBot('diamond', view({ units: 0n }), fixed(0.9)).action, 'buy');
});

test('herd follows the majority of the last minute; swing trades at random', () => {
  assert.equal(decideBot('herd', view({ buys60s: 3, sells60s: 1 }), fixed(0.5)).action, 'buy');
  assert.equal(decideBot('herd', view({ buys60s: 1, sells60s: 3 }), fixed(0.5)).action, 'sell');
  assert.equal(decideBot('herd', view({ buys60s: 2, sells60s: 2 }), fixed(0.5)).action, 'wait');
  assert.equal(decideBot('swing', view(), fixed(0.1)).action, 'buy');
  assert.equal(decideBot('swing', view(), fixed(0.5)).action, 'sell');
  assert.equal(decideBot('swing', view(), fixed(0.9)).action, 'wait');
});

test('bots keep 1 HBAR in reserve and never sell more than they hold', () => {
  assert.deepEqual(decideBot('swing', view({ tinybars: HBAR }), fixed(0.1)), { action: 'wait' });
  const sell = decideBot('swing', view({ units: 3n }), fixed(0.5));
  if (sell.action === 'sell') assert.ok(sell.units <= 3n);
});
