// S6 (PRP §4.9, §3.1): (1) time and fee to create a custodial account (feeds the
// ~10 s join target), (2) the maximum transfer-list size for payouts (POT fan-out)
// and for HBAR transfers, so payouts can be batched under it.
import { hbarToTinybars, tinybarsToHbar } from '@shark-bluff/core';
import { buildTransfer, createAccount, fanOut, feeTinybars, generateEd25519Key, submit } from '@shark-bluff/hedera';
import { Spike } from './harness.ts';
import { createSpikeToken, spikeContext } from './fixtures.ts';

const SIZES = [4, 9, 10, 11];

const spike = new Spike('S6', 'transfer-list limits and custodial account time/cost');
await spike.run(async (s) => {
  const ctx = spikeContext(s);
  const HOUSE = ctx.house.accountId;
  const POT = ctx.pot.accountId;
  const count = Math.max(Number(process.env.S6_ACCOUNTS ?? 11), Math.max(...SIZES));

  // 1) Custodial account creation: execute -> receipt latency and network fee.
  const samples: Array<{ label: string; latencyMs: number; fee: bigint }> = [];
  async function timedCreate(label: string, hbar: string, maxAuto: number): Promise<string> {
    const key = generateEd25519Key();
    const result = await createAccount(
      ctx.op,
      { publicKey: key.publicKey, initialTinybars: hbarToTinybars(hbar), maxAutoAssociations: maxAuto, memo: `sharkbluff S6 ${label}` },
      { record: true },
    );
    s.require(`create ${label}`, result);
    const fee = feeTinybars(result.record!);
    samples.push({ label, latencyMs: result.latencyMs, fee });
    s.log(`      ${result.accountId}: ${result.latencyMs} ms execute->receipt, fee ${tinybarsToHbar(fee)} HBAR`);
    return result.accountId!;
  }

  const recipients: string[] = [];
  recipients.push(await timedCreate(`account 1 (START_HBAR=${ctx.env.startHbar}, maxAuto 1)`, ctx.env.startHbar, 1));
  for (let i = 2; i <= count; i += 1) recipients.push(await timedCreate(`account ${i} (1 HBAR, maxAuto 1)`, '1', 1));
  await timedCreate('comparison account (1 HBAR, maxAuto 0)', '1', 0);

  const latencies = samples.map((x) => x.latencyMs).sort((a, b) => a - b);
  const median = latencies[Math.floor(latencies.length / 2)]!;
  const fees = samples.map((x) => x.fee);
  s.log(`account creation over ${latencies.length} runs: min ${latencies[0]} ms, median ${median} ms, max ${latencies.at(-1)} ms`);
  s.log(`fees: START_HBAR account ${tinybarsToHbar(fees[0]!)} HBAR; 1-HBAR accounts ${tinybarsToHbar(fees[1]!)} HBAR; maxAuto 0 ${tinybarsToHbar(fees.at(-1)!)} HBAR`);
  s.check('custodial account creation time and fee measured', samples.length === count + 1, `median ${median} ms`);

  // 2) Token transfer-list size, payout shape: POT -> k recipients (k + 1 entries).
  const tokenId = await createSpikeToken(s, ctx, 'S6');
  s.require(
    'seed POT with 1000.00 spike DIAM',
    await submit(ctx.houseClient, buildTransfer({ token: { tokenId, moves: [{ accountId: HOUSE, amount: -100_000n }, { accountId: POT, amount: 100_000n }] } })),
  );
  const tokenRuns: Array<{ entries: number; status: string }> = [];
  for (const k of SIZES) {
    const result = await submit(ctx.potClient, buildTransfer({ token: { tokenId, moves: fanOut(POT, recipients.slice(0, k), 100n) } }));
    s.tx(`POT -> ${k} recipients (${k + 1} token entries)`, result);
    tokenRuns.push({ entries: k + 1, status: result.status });
  }

  // 3) HBAR transfer-list size: OPERATOR -> k recipients, 1 tinybar each.
  const hbarRuns: Array<{ entries: number; status: string }> = [];
  for (const k of SIZES) {
    const result = await submit(ctx.op, buildTransfer({ hbar: fanOut(ctx.env.operator.accountId, recipients.slice(0, k), 1n) }));
    s.tx(`OPERATOR -> ${k} recipients (${k + 1} HBAR entries)`, result);
    hbarRuns.push({ entries: k + 1, status: result.status });
  }

  const summarize = (name: string, runs: Array<{ entries: number; status: string }>) => {
    const ok = runs.filter((r) => r.status === 'SUCCESS').map((r) => r.entries);
    const largest = ok.length ? Math.max(...ok) : 0;
    const firstFail = runs.find((r) => r.status !== 'SUCCESS');
    s.log(`${name}: largest successful list ${largest} entries; first failure ${firstFail ? `${firstFail.entries} entries -> ${firstFail.status}` : `none up to ${Math.max(...runs.map((r) => r.entries))} entries`}`);
    return largest;
  };
  const tokenMax = summarize('token transfer list', tokenRuns);
  const hbarMax = summarize('HBAR transfer list', hbarRuns);
  s.check('token transfer-list limit measured', tokenMax >= SIZES[0]! + 1, `${tokenMax} entries`);
  s.check('HBAR transfer-list limit measured', hbarMax >= SIZES[0]! + 1, `${hbarMax} entries`);
  return `payout batches of <= ${tokenMax - 1} recipients per POT transfer; account creation median ${median} ms`;
});
