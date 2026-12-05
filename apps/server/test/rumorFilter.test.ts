import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRumor } from '../src/shark/rumorFilter.ts';
import { SCRIPTED_RUMORS } from '../src/shark/rumors.ts';

test('every scripted rumor passes the filter and gets the [in-game] prefix', () => {
  for (const rumor of SCRIPTED_RUMORS) {
    const result = checkRumor(rumor, { handles: ['alice', 'bob'] });
    assert.equal(result.ok, true, rumor);
    if (result.ok) assert.ok(result.text.startsWith('[in-game] '));
  }
});

test('real people, companies, tokens, links and real-world claims are dropped', () => {
  const bad = [
    'Elon is buying DIAM tomorrow',
    'The SEC is investigating the pot',
    'Swap your DIAM for bitcoin now',
    'HBAR is crashing everywhere',
    'Read more at https://example.com',
    'see sharkbluff.io for details',
    'Binance will list DIAM',
    'DM @alice for the real numbers',
    'The pot was hacked last night',
    'mail me at x@y.zz',
  ];
  for (const rumor of bad) assert.equal(checkRumor(rumor).ok, false, rumor);
});

test('harassment, naming players, oversize and control characters are dropped', () => {
  assert.equal(checkRumor('Only an idiot holds now').ok, false);
  assert.equal(checkRumor('alice is about to dump everything', { handles: ['alice'] }).ok, false);
  assert.equal(checkRumor('x'.repeat(201)).ok, false);
  assert.equal(checkRumor('hidden‮flip').ok, false);
  assert.equal(checkRumor('   ').ok, false);
  // Words that merely contain a blocked term are fine.
  assert.equal(checkRumor('Holders are sending signals, the season is turning').ok, true);
});
