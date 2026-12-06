// S3 (PRP §4.1): every buy and sell is ONE TransferTransaction carrying the HBAR
// leg and the token leg, signed by both parties, with HOUSE paying the network fee.
// A sell's DIAM goes to the sell desk (DESK), since the treasury is fee-exempt (S1).
import { assessedFees, buildTransfer, hbarDelta, submit, tokenDelta } from '@shark-bluff/hedera';
import { Spike } from './harness.ts';
import { createSpikeToken, createTempPlayer, spikeContext } from './fixtures.ts';

const spike = new Spike('S3', 'atomic HBAR <-> token swap signed by two parties (PRP §4.1)');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const POT = ctx.pot.accountId;
  const DESK = ctx.desk.accountId;
  const { num, den } = ctx.env.tax;
  const tokenId = await createSpikeToken(s, ctx, 'S3');
  const p = await createTempPlayer(s, ctx, 'player P', '5');
  const P = p.accountId;

  // Buy: P pays 1 HBAR, HOUSE delivers 10.00 DIAM. HOUSE is the payer (client operator).
  const price = 100_000_000n;
  const bought = 1_000n;
  const buy = await submit(
    ctx.houseClient,
    buildTransfer({
      hbar: [{ accountId: P, amount: -price }, { accountId: HOUSE, amount: price }],
      token: { tokenId, moves: [{ accountId: HOUSE, amount: -bought }, { accountId: P, amount: bought }] },
      memo: 'sharkbluff S3 buy',
    }),
    { signers: [p.privateKey], record: true },
  );
  s.tx('buy: P 1 HBAR <-> HOUSE 10.00 DIAM', buy);
  s.check('buy settles both legs in one transaction', buy.ok, buy.status);
  if (buy.record) {
    s.check('buy: P pays exactly the price; HOUSE pays the network fee', hbarDelta(buy.record, P) === -price, `P HBAR delta ${hbarDelta(buy.record, P)} tinybars`);
    s.check('buy: P receives the tokens', tokenDelta(buy.record, tokenId, P) === bought);
  }

  // Sell: P sends 10.00 DIAM to the desk, HOUSE pays 0.5 HBAR. The exit tax is assessed in the same transaction.
  const sold = 1_000n;
  const refund = 50_000_000n;
  const sellTx = () =>
    buildTransfer({
      hbar: [{ accountId: HOUSE, amount: -refund }, { accountId: P, amount: refund }],
      token: { tokenId, moves: [{ accountId: P, amount: -sold }, { accountId: DESK, amount: sold }] },
      memo: 'sharkbluff S3 sell',
    });
  const sell = await submit(ctx.houseClient, sellTx(), { signers: [p.privateKey], record: true });
  s.tx('sell: P 10.00 DIAM -> DESK, HOUSE 0.5 HBAR -> P', sell);
  s.check('sell settles both legs in one transaction', sell.ok, sell.status);
  if (sell.record) {
    const expectedTax = (sold * BigInt(num)) / BigInt(den);
    const fees = assessedFees(sell.record, tokenId);
    s.check('sell: P receives exactly the refund', hbarDelta(sell.record, P) === refund);
    s.check(
      `sell: exit tax ${num}/${den} assessed to POT inside the swap`,
      fees.some((f) => f.collector === POT && f.amount === expectedTax),
      fees.map((f) => `${f.amount} -> ${f.collector}`).join('; ') || 'no fee',
    );
    s.check('sell: the desk receives the tokens net of tax', tokenDelta(sell.record, tokenId, DESK) === sold - expectedTax);
  }

  // Negative: without the player's signature the whole swap is rejected.
  const unsigned = await submit(ctx.houseClient, sellTx());
  s.tx('sell without the player signature', unsigned);
  s.check('a swap missing the player signature is rejected', unsigned.status === 'INVALID_SIGNATURE', unsigned.status);

  // Negative: atomicity. P cannot pay 1000 HBAR, so the token leg must not happen either.
  const unaffordable = await submit(
    ctx.houseClient,
    buildTransfer({
      hbar: [{ accountId: P, amount: -100_000_000_000n }, { accountId: HOUSE, amount: 100_000_000_000n }],
      token: { tokenId, moves: [{ accountId: HOUSE, amount: -bought }, { accountId: P, amount: bought }] },
    }),
    { signers: [p.privateKey] },
  );
  s.tx('buy that P cannot afford', unaffordable);
  s.check('an unaffordable swap fails as a whole', unaffordable.status === 'INSUFFICIENT_ACCOUNT_BALANCE', unaffordable.status);
  return 'atomic two-party swaps work';
});
