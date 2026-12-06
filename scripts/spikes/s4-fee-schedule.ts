// S4 (PRP §4.9): HOUSE (fee-schedule key) can clear the custom fees for the
// cash-out window, then restore the 20% exit tax for the next round. The test
// sells go to the sell desk (DESK): the treasury is fee-exempt (S1).
import { buildFeeScheduleUpdate, describeFees, submit, tokenInfo } from '@shark-bluff/hedera';
import { Spike } from './harness.ts';
import { createSpikeToken, createTempPlayer, moveTokens, productionFees, spikeContext } from './fixtures.ts';

const spike = new Spike('S4', 'clear and restore the fee schedule (PRP §4.9)');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const DESK = ctx.desk.accountId;
  const POT = ctx.pot.accountId;
  const { num, den } = ctx.env.tax;
  const tokenId = await createSpikeToken(s, ctx, 'S4');
  const p = await createTempPlayer(s, ctx, 'player P');
  const common = { tokenId, potId: POT, payer: ctx.houseClient };

  const seed = await moveTokens(s, { ...common, label: 'seed: HOUSE -> P 100.00', signers: [], from: HOUSE, to: p.accountId, units: 10_000n });
  if (!seed.ok) throw new Error(`seed transfer failed with ${seed.status}`);

  const before = await tokenInfo(ctx.houseClient, tokenId);
  s.check('the token starts with the exit tax', before.customFees.length === 1, describeFees(before.customFees).join('; '));

  s.require('clear the fee schedule (cash-out window opens)', await submit(ctx.houseClient, buildFeeScheduleUpdate(tokenId, [])));
  const cleared = await tokenInfo(ctx.houseClient, tokenId);
  s.check('the fee schedule is empty', cleared.customFees.length === 0, describeFees(cleared.customFees).join('; ') || 'no fees');
  const free = await moveTokens(s, { ...common, label: 'P -> DESK 10.00 during cash-out', signers: [p.privateKey], from: p.accountId, to: DESK, units: 1_000n });
  s.check('no tax during the cash-out window', free.ok && free.fees.length === 0, free.status);

  s.require('restore the exit tax (cash-out window closes)', await submit(ctx.houseClient, buildFeeScheduleUpdate(tokenId, productionFees(ctx))));
  const restored = await tokenInfo(ctx.houseClient, tokenId);
  s.check('the fee schedule is restored', restored.customFees.length === 1, describeFees(restored.customFees).join('; '));
  const taxed = await moveTokens(s, { ...common, label: 'P -> DESK 10.00 after restore', signers: [p.privateKey], from: p.accountId, to: DESK, units: 1_000n });
  const expected = (1_000n * BigInt(num)) / BigInt(den);
  s.check('the tax applies again after restore', taxed.ok && taxed.fees.some((f) => f.collector === POT && f.amount === expected), `expected ${expected} units to POT`);
  return 'fee schedule cleared and restored';
});
