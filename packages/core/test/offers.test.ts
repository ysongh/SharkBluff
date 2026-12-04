import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_OFFERS_PER_PLAYER, quoteOfferAccept } from '../src/offers.ts';

const TAX = { num: 1n, den: 5n };

test('offer acceptance: tax to POT out of the tokens sent, HBAR for every token sent', () => {
  // 10 DIAM at 0.012 HBAR each: POT 2 DIAM, SHARK 8 DIAM, player 0.12 HBAR.
  const quote = quoteOfferAccept({ units: 1_000n, priceTinybarsPerToken: 1_200_000n, tax: TAX });
  assert.deepEqual(quote, {
    units: 1_000n,
    taxUnits: 200n,
    sharkReceivesUnits: 800n,
    playerReceivesTinybars: 12_000_000n,
  });
});

test('offer payment rounds down and inputs are validated', () => {
  assert.equal(quoteOfferAccept({ units: 1n, priceTinybarsPerToken: 3n, tax: TAX }).playerReceivesTinybars, 0n);
  assert.equal(quoteOfferAccept({ units: 3n, priceTinybarsPerToken: 50n, tax: TAX }).playerReceivesTinybars, 1n);
  assert.throws(() => quoteOfferAccept({ units: 0n, priceTinybarsPerToken: 1n, tax: TAX }), RangeError);
  assert.throws(() => quoteOfferAccept({ units: 1n, priceTinybarsPerToken: 0n, tax: TAX }), RangeError);
  assert.equal(MAX_OFFERS_PER_PLAYER, 3);
});
