// S1 (PRP §4.2 VERIFY): transfers sent by HOUSE (buys, setup) and by POT
// (payouts) are NOT taxed; transfers sent by players ARE (TAX_NUM/TAX_DEN to POT,
// netOfTransfers=false).
// Testnet (2026-12-06) exempts the treasury from custom fees even as a receiver,
// so a sell to HOUSE escapes the tax. Sells therefore go to the sell desk (DESK, a
// plain account), and case (b) checks a sell to DESK. Two observations record the
// reason: a sell to HOUSE is untaxed, and DESK's sweep back to HOUSE is untaxed.
// If the design fails, try the PRP fallbacks in order:
//   1. add HOUSE as collector of a negligible fixed fee, allCollectorsAreExempt=true
//   2. make HOUSE the collector of the 20% fee (POT becomes a ledger sub-balance)
// Runs on a throwaway token with the production fee configuration.
import { buildFeeScheduleUpdate, buildTransfer, exitTaxFees, submit } from '@shark-bluff/hedera';
import { Spike } from './harness.ts';
import { createSpikeToken, createTempPlayer, moveTokens, spikeContext } from './fixtures.ts';

interface CaseResult {
  houseUntaxed: boolean;
  sellTaxed: boolean;
  potUntaxed: boolean | null;
  p2pTaxed: boolean;
}

const spike = new Spike('S1', 'fee exemption (PRP §4.2)');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const POT = ctx.pot.accountId;
  const DESK = ctx.desk.accountId;
  const { num, den } = ctx.env.tax;
  const tax = (units: bigint) => (units * BigInt(num)) / BigInt(den);

  const tokenId = await createSpikeToken(s, ctx, 'S1');
  const p1 = await createTempPlayer(s, ctx, 'player P1');
  const p2 = await createTempPlayer(s, ctx, 'player P2');
  // Seed POT so the payout case has a balance under every fee configuration.
  s.require(
    'seed POT with 10.00 spike DIAM',
    await submit(
      ctx.houseClient,
      buildTransfer({ token: { tokenId, moves: [{ accountId: HOUSE, amount: -1_000n }, { accountId: POT, amount: 1_000n }] } }),
    ),
  );

  async function runCase(label: string, collector: string, includePot: boolean): Promise<CaseResult> {
    s.log(`--- ${label}`);
    const common = { tokenId, potId: POT };
    const a = await moveTokens(s, {
      ...common,
      label: `${label} (a) HOUSE -> P1 100.00 (buy shape)`,
      payer: ctx.houseClient,
      signers: [],
      from: HOUSE,
      to: p1.accountId,
      units: 10_000n,
    });
    const houseUntaxed = s.observe('(a) a transfer sent by HOUSE is not taxed', a.ok && a.fees.length === 0);

    const sold = 5_000n;
    const b = await moveTokens(s, {
      ...common,
      label: `${label} (b) P1 -> DESK 50.00 (sell shape: to the sell desk)`,
      payer: ctx.houseClient,
      signers: [p1.privateKey],
      from: p1.accountId,
      to: DESK,
      units: sold,
    });
    const sellTaxed = s.observe(
      `(b) a player selling to the desk pays ${num}/${den} to ${collector === POT ? 'POT' : 'HOUSE'}`,
      b.ok && b.fees.some((f) => f.collector === collector && f.amount === tax(sold)),
      `expected ${tax(sold)} units`,
    );

    let potUntaxed: boolean | null = null;
    if (includePot) {
      const c = await moveTokens(s, {
        ...common,
        label: `${label} (c) POT -> P1 1.00 (payout shape)`,
        payer: ctx.potClient,
        signers: [],
        from: POT,
        to: p1.accountId,
        units: 100n,
      });
      potUntaxed = s.observe('(c) a transfer sent by POT is not taxed', c.ok && c.fees.length === 0);
    }

    const d = await moveTokens(s, {
      ...common,
      label: `${label} (d) P1 -> P2 10.00 (player to player)`,
      payer: ctx.houseClient,
      signers: [p1.privateKey],
      from: p1.accountId,
      to: p2.accountId,
      units: 1_000n,
    });
    const p2pTaxed = s.observe(
      '(d) a player-to-player transfer is taxed',
      d.ok && d.fees.some((f) => f.collector === collector && f.amount === tax(1_000n)),
    );
    return { houseUntaxed, sellTaxed, potUntaxed, p2pTaxed };
  }

  const primary = await runCase('primary design: 20% to POT, sells to the desk', POT, true);

  // Why sells go to the desk, and the desk's way back (observations, not part of the verdict).
  const common = { tokenId, potId: POT };
  const toHouse = await moveTokens(s, {
    ...common,
    label: 'observe: P1 -> HOUSE 10.00 (a sell straight to the treasury)',
    payer: ctx.houseClient,
    signers: [p1.privateKey],
    from: p1.accountId,
    to: HOUSE,
    units: 1_000n,
  });
  s.observe('a transfer into HOUSE (the treasury) is untaxed, which is why sells go to the desk', toHouse.ok && toHouse.fees.length === 0);
  const sweep = await moveTokens(s, {
    ...common,
    label: 'observe: DESK -> HOUSE 10.00 (sweep back to the treasury)',
    payer: ctx.houseClient,
    signers: [ctx.desk.privateKey],
    from: DESK,
    to: HOUSE,
    units: 1_000n,
  });
  s.observe('a sweep from the desk back to HOUSE is untaxed', sweep.ok && sweep.fees.length === 0);

  if (primary.houseUntaxed && primary.sellTaxed && primary.potUntaxed && primary.p2pTaxed) {
    s.check('PRP §4.2 holds with the sell desk: HOUSE and POT untaxed; sells to the desk and player transfers taxed to POT', true);
    return 'the sell-desk design holds, no fallback needed';
  }
  if (!primary.sellTaxed || !primary.p2pTaxed) {
    s.check('player transfers are taxed as designed', false, 'not covered by the PRP fallbacks');
    return 'player transfers were not taxed as designed: owner decision needed';
  }

  s.log('--- fallback 1: + fixed 1-unit fee collected by HOUSE, allCollectorsAreExempt=true');
  s.require(
    'fee schedule -> fallback 1',
    await submit(
      ctx.houseClient,
      buildFeeScheduleUpdate(
        tokenId,
        exitTaxFees({
          collectorId: POT,
          numerator: num,
          denominator: den,
          allCollectorsAreExempt: true,
          extraFixedFee: { collectorId: HOUSE, units: 1n, tokenId },
        }),
      ),
    ),
  );
  const f1 = await runCase('fallback 1', POT, true);
  if (f1.houseUntaxed && f1.sellTaxed && f1.potUntaxed && f1.p2pTaxed) {
    s.check('fallback 1 works: HOUSE and POT untaxed, player transfers taxed', true);
    return 'FALLBACK 1 required: record it in the report, evidence.md and README Known limitations';
  }

  s.log('--- fallback 2: HOUSE collects the 20% fee; POT is tracked as a ledger sub-balance of HOUSE');
  s.require(
    'fee schedule -> fallback 2',
    await submit(ctx.houseClient, buildFeeScheduleUpdate(tokenId, exitTaxFees({ collectorId: HOUSE, numerator: num, denominator: den }))),
  );
  // Under fallback 2 HOUSE collects the fee itself, so the decisive checks are
  // (a) HOUSE untaxed and (d) player transfers taxed.
  const f2 = await runCase('fallback 2', HOUSE, false);
  const ok = s.check('fallback 2 works: HOUSE untaxed, player transfers taxed to HOUSE', f2.houseUntaxed && f2.p2pTaxed);
  return ok
    ? 'FALLBACK 2 required: POT becomes a ledger sub-balance of HOUSE; record it in the README'
    : 'no configuration satisfied PRP §4.2: owner decision needed';
});
