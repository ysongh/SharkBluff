// S2 (PRP §4.5 VERIFY): a frozen account can neither send nor receive DIAM, and
// TokenUnfreeze can be scheduled as a long-term schedule (waitForExpiry) that
// the network executes at the lock end. Fallback: a server timer unfreezes at
// lock end (and, in the game, posts 'unlock' to HCS with the tx ID).
import {
  buildFreeze,
  buildScheduledUnfreeze,
  buildUnfreeze,
  hashscan,
  receiptStatus,
  scheduleInfo,
  submit,
} from '@shark-bluff/hedera';
import { Spike, sleep } from './harness.ts';
import { createSpikeToken, createTempPlayer, moveTokens, spikeContext } from './fixtures.ts';

const spike = new Spike('S2', 'freeze + scheduled unfreeze (PRP §4.5)');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const lockSeconds = Number(process.env.S2_LOCK_SECONDS ?? 45);
  const tokenId = await createSpikeToken(s, ctx, 'S2');
  const p = await createTempPlayer(s, ctx, 'player P');
  const common = { tokenId, potId: ctx.pot.accountId, payer: ctx.houseClient };

  const seed = await moveTokens(s, { ...common, label: 'seed: HOUSE -> P 100.00', signers: [], from: HOUSE, to: p.accountId, units: 10_000n });
  if (!seed.ok) throw new Error(`seed transfer failed with ${seed.status}`);

  s.require('freeze P (HOUSE holds the freeze key)', await submit(ctx.houseClient, buildFreeze(tokenId, p.accountId)));
  const send = await moveTokens(s, { ...common, label: 'P -> HOUSE while frozen', signers: [p.privateKey], from: p.accountId, to: HOUSE, units: 1_000n });
  s.check('a frozen account cannot send DIAM', send.status === 'ACCOUNT_FROZEN_FOR_TOKEN', send.status);
  const receive = await moveTokens(s, { ...common, label: 'HOUSE -> P while frozen', signers: [], from: HOUSE, to: p.accountId, units: 1_000n });
  s.check('a frozen account cannot receive DIAM', receive.status === 'ACCOUNT_FROZEN_FOR_TOKEN', receive.status);

  const unlockAt = new Date(Date.now() + lockSeconds * 1000);
  const scheduled = await submit(
    ctx.houseClient,
    buildScheduledUnfreeze({ tokenId, accountId: p.accountId, at: unlockAt, payerId: HOUSE, memo: 'sharkbluff S2 scheduled unfreeze' }),
  );
  s.tx(`schedule TokenUnfreeze for ${unlockAt.toISOString()}`, scheduled);

  if (!scheduled.ok) {
    s.observe('TokenUnfreeze can be scheduled with waitForExpiry', false, scheduled.status);
    s.log(`--- fallback (PRP §4.5): server-timer unfreeze at lock end (${lockSeconds}s)`);
    await sleep(Math.max(0, unlockAt.getTime() - Date.now()));
    s.require('fallback: TokenUnfreeze at lock end', await submit(ctx.houseClient, buildUnfreeze(tokenId, p.accountId)));
    const after = await moveTokens(s, { ...common, label: 'P -> HOUSE after timer unfreeze', signers: [p.privateKey], from: p.accountId, to: HOUSE, units: 1_000n });
    s.check('timer unfreeze restores transfers', after.ok, after.status);
    return `FALLBACK required: scheduling TokenUnfreeze failed with ${scheduled.status}; use a server timer`;
  }

  const scheduleId = scheduled.receipt!.scheduleId!.toString();
  const scheduledTxId = scheduled.receipt!.scheduledTransactionId?.toString() ?? null;
  s.link('schedule', hashscan.schedule('testnet', scheduleId));
  s.log(`schedule ${scheduleId}; scheduled transaction ${scheduledTxId ?? 'n/a'}`);
  const pending = await scheduleInfo(ctx.houseClient, scheduleId);
  s.check('the schedule waits for the lock end', pending.executed == null && pending.waitForExpiry === true);

  await sleep(Math.max(0, unlockAt.getTime() - Date.now()));
  let executedAt: Date | null = null;
  const deadline = unlockAt.getTime() + 90_000;
  while (Date.now() < deadline) {
    const info = await scheduleInfo(ctx.houseClient, scheduleId);
    if (info.executed) {
      executedAt = info.executed.toDate();
      break;
    }
    await sleep(5_000);
  }
  const lag = executedAt ? ((executedAt.getTime() - unlockAt.getTime()) / 1000).toFixed(1) : null;
  s.check('the network executed the scheduled unfreeze at the lock end', executedAt != null, executedAt ? `executed ${executedAt.toISOString()}, ${lag} s after lock end` : 'not executed within 90 s of lock end');

  if (scheduledTxId) {
    const status = await receiptStatus(ctx.houseClient, scheduledTxId);
    s.tx('scheduled TokenUnfreeze (executed by the network)', { txId: scheduledTxId, status, stage: 'consensus' });
    s.check('the scheduled transaction succeeded', status === 'SUCCESS', status);
  }

  const after = await moveTokens(s, { ...common, label: 'P -> HOUSE after scheduled unfreeze', signers: [p.privateKey], from: p.accountId, to: HOUSE, units: 1_000n });
  s.check('transfers work again after the scheduled unfreeze', after.ok, after.status);
  return `long-term scheduled unfreeze works (schedule ${scheduleId})`;
});
