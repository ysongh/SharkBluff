// Offline construction tests. Each transaction is built with the real builders,
// frozen against a fixed node and payer, serialized to bytes and parsed back.
// Nothing is sent to a network: this checks our transaction bodies, it is NOT
// testnet evidence (the spikes in scripts/spikes/ provide that).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountCreateTransaction,
  AccountId,
  CustomFixedFee,
  CustomFractionalFee,
  PrivateKey,
  ScheduleCreateTransaction,
  Timestamp,
  TokenCreateTransaction,
  TokenFeeScheduleUpdateTransaction,
  TokenFreezeTransaction,
  TokenSupplyType,
  TokenUnfreezeTransaction,
  Transaction,
  TransactionId,
  TransferTransaction,
} from '@hiero-ledger/sdk';
import {
  DIAM,
  buildAccountCreate,
  buildDiamTokenCreate,
  buildFeeScheduleUpdate,
  buildFreeze,
  buildScheduledUnfreeze,
  buildTransfer,
  buildUnfreeze,
  exitTaxFees,
  fanOut,
  fromMirrorTxId,
  mirrorHbarBalance,
  parsePrivateKey,
  toMirrorTxId,
  tokenMovements,
} from '../src/index.ts';

const HOUSE = '0.0.1001';
const POT = '0.0.1002';
const PLAYER = '0.0.1003';
const TOKEN = '0.0.2001';
const houseKey = PrivateKey.generateED25519();

function roundTrip(tx: Transaction): Transaction {
  tx.setNodeAccountIds([AccountId.fromString('0.0.3')]);
  tx.setTransactionId(TransactionId.generate(HOUSE));
  tx.freeze();
  return Transaction.fromBytes(tx.toBytes());
}

test('exit tax: 20% fractional fee to POT with netOfTransfers=false (Inclusive)', () => {
  const fees = exitTaxFees({ collectorId: POT, numerator: 1, denominator: 5 });
  assert.equal(fees.length, 1);
  const fee = fees[0];
  assert.ok(fee instanceof CustomFractionalFee);
  assert.equal(fee.numerator?.toNumber(), 1);
  assert.equal(fee.denominator?.toNumber(), 5);
  assert.equal(fee.assessmentMethod?.valueOf(), false);
  assert.equal(fee.feeCollectorAccountId?.toString(), POT);
  assert.equal(fee.allCollectorsAreExempt, false);
});

test('fallback 1 adds a 1-unit fixed fee to HOUSE and exempts all collectors', () => {
  const fees = exitTaxFees({
    collectorId: POT,
    numerator: 1,
    denominator: 5,
    allCollectorsAreExempt: true,
    extraFixedFee: { collectorId: HOUSE, units: 1n },
  });
  assert.equal(fees.length, 2);
  const fixed = fees[1];
  assert.ok(fixed instanceof CustomFixedFee);
  assert.equal(fixed.amount?.toString(), '1');
  assert.equal(fixed.feeCollectorAccountId?.toString(), HOUSE);
  assert.equal(fixed.denominatingTokenId?.toString(), '0.0.0'); // sentinel: the token itself
  assert.ok(fees.every((fee) => fee.allCollectorsAreExempt));
});

test('DIAM token create keeps the PRP §4.1 parameters through serialization', () => {
  const tx = buildDiamTokenCreate({
    treasuryId: HOUSE,
    houseKey: houseKey.publicKey,
    customFees: exitTaxFees({ collectorId: POT, numerator: 1, denominator: 5 }),
    memo: 'offline test',
  });
  const parsed = roundTrip(tx);
  assert.ok(parsed instanceof TokenCreateTransaction);
  assert.equal(parsed.tokenName, 'Diamond');
  assert.equal(parsed.tokenSymbol, 'DIAM');
  assert.equal(parsed.decimals?.toNumber(), DIAM.decimals);
  assert.equal(parsed.initialSupply?.toString(), '1000000000');
  assert.equal(parsed.maxSupply?.toString(), '1000000000');
  assert.equal(parsed.supplyType?.toString(), TokenSupplyType.Finite.toString());
  assert.equal(parsed.treasuryAccountId?.toString(), HOUSE);
  assert.equal(parsed.freezeDefault, false);
  for (const key of [parsed.adminKey, parsed.freezeKey, parsed.feeScheduleKey]) {
    assert.equal(key?.toString(), houseKey.publicKey.toString());
  }
  assert.equal(parsed.customFees.length, 1);
  const fee = parsed.customFees[0];
  assert.ok(fee instanceof CustomFractionalFee);
  assert.equal(fee.feeCollectorAccountId?.toString(), POT);
  assert.notEqual(fee.assessmentMethod?.valueOf(), true, 'must not be net of transfers');
});

test('atomic swap: one transaction carries the HBAR leg and the token leg', () => {
  const tx = buildTransfer({
    hbar: [
      { accountId: PLAYER, amount: -100_000_000n },
      { accountId: HOUSE, amount: 100_000_000n },
    ],
    token: {
      tokenId: TOKEN,
      moves: [
        { accountId: HOUSE, amount: -1000n },
        { accountId: PLAYER, amount: 1000n },
      ],
    },
  });
  const parsed = roundTrip(tx);
  assert.ok(parsed instanceof TransferTransaction);
  assert.equal(parsed.hbarTransfers.get(PLAYER)?.toTinybars().toString(), '-100000000');
  assert.equal(parsed.hbarTransfers.get(HOUSE)?.toTinybars().toString(), '100000000');
  assert.equal(parsed.tokenTransfers.get(TOKEN)?.get(PLAYER)?.toString(), '1000');
  assert.equal(parsed.tokenTransfers.get(TOKEN)?.get(HOUSE)?.toString(), '-1000');
});

test('transfer legs must net to zero', () => {
  assert.throws(
    () => buildTransfer({ hbar: [{ accountId: PLAYER, amount: -1n }, { accountId: HOUSE, amount: 2n }] }),
    /do not net to zero/,
  );
  assert.throws(
    () => buildTransfer({ token: { tokenId: TOKEN, moves: [{ accountId: PLAYER, amount: 5n }] } }),
    /do not net to zero/,
  );
});

test('fanOut builds a balanced payout list', () => {
  const moves = fanOut(POT, ['0.0.11', '0.0.12', '0.0.13'], 100n);
  assert.deepEqual(moves, [
    { accountId: POT, amount: -300n },
    { accountId: '0.0.11', amount: 100n },
    { accountId: '0.0.12', amount: 100n },
    { accountId: '0.0.13', amount: 100n },
  ]);
});

test('scheduled unfreeze waits for expiry at the lock end and is paid by HOUSE', () => {
  const at = new Date(Date.UTC(2026, 11, 4, 12, 0, 0));
  const tx = buildScheduledUnfreeze({ tokenId: TOKEN, accountId: PLAYER, at, payerId: HOUSE, memo: 'unlock' });
  // SDK 2.91.0's ScheduleCreateTransaction getters throw once the transaction is
  // frozen (_requireNotFrozen), so read them before freezing...
  assert.equal(tx.waitForExpiry, true);
  assert.equal(tx.expirationTime?.toDate().getTime(), at.getTime());
  assert.equal(tx.payerAccountId?.toString(), HOUSE);
  // ...then check that the body serializes and parses back as a schedule create.
  assert.ok(roundTrip(tx) instanceof ScheduleCreateTransaction);
});

test('account create: START_HBAR in tinybars and one auto-association slot', () => {
  const key = PrivateKey.generateED25519();
  const parsed = roundTrip(
    buildAccountCreate({ publicKey: key.publicKey, initialTinybars: 2_000_000_000n, maxAutoAssociations: 1, memo: 'p' }),
  );
  assert.ok(parsed instanceof AccountCreateTransaction);
  assert.equal(parsed.initialBalance?.toTinybars().toString(), '2000000000');
  assert.equal(parsed.maxAutomaticTokenAssociations?.toNumber(), 1);
  assert.equal(parsed.key?.toString(), key.publicKey.toString());
});

test('toMirrorTxId converts SDK transaction IDs to the mirror REST form', () => {
  const sdkId = TransactionId.withValidStart(AccountId.fromString('0.0.5'), new Timestamp(1700000000, 123)).toString();
  assert.equal(toMirrorTxId(sdkId), '0.0.5-1700000000-000000123');
  assert.equal(toMirrorTxId('0.0.5@1700000000.5?scheduled'), '0.0.5-1700000000-000000005?scheduled=true');
  assert.throws(() => toMirrorTxId('0.0.5-1700000000-000000123'));
});

test('parsePrivateKey: DER round-trip, raw hex needs a type, errors never echo the key', () => {
  const key = PrivateKey.generateED25519();
  assert.ok(parsePrivateKey(key.toStringDer()).publicKey.equals(key.publicKey));
  const raw = key.toStringRaw();
  assert.ok(parsePrivateKey(raw, 'ed25519').publicKey.equals(key.publicKey));
  assert.ok(parsePrivateKey(`0x${raw}`, 'ed25519').publicKey.equals(key.publicKey));
  const noEcho = (err: unknown) => err instanceof Error && !err.message.includes(raw);
  assert.throws(() => parsePrivateKey(raw), noEcho);
  assert.throws(() => parsePrivateKey(`zz${raw}`), noEcho);
});

test('preset transaction IDs: generated for the payer, parsed back, valid start recovered', async () => {
  const { newTransactionId, txValidStartMs, TX_VALID_DURATION_MS } = await import('../src/index.ts');
  const before = Date.now();
  const txId = newTransactionId('0.0.1234');
  assert.match(txId, /^0\.0\.1234@\d+\.\d+$/);
  assert.equal(TransactionId.fromString(txId).toString(), txId);
  const start = txValidStartMs(txId);
  // The SDK backdates valid start by a few seconds to tolerate clock skew.
  assert.ok(start <= before + 1_000 && start >= before - 60_000, `valid start ${start} vs now ${before}`);
  assert.equal(txValidStartMs('0.0.5@1700000000.123456789'), 1_700_000_000_123);
  assert.equal(TX_VALID_DURATION_MS, 120_000);
});

test('custodial keys: ED25519, DER round-trip, public key derivable from the private key', async () => {
  const { generateCustodialKey, publicKeyRawOf } = await import('../src/index.ts');
  const key = generateCustodialKey();
  const parsed = parsePrivateKey(key.privateKeyDer);
  assert.equal(parsed.type, 'ED25519');
  assert.equal(parsed.publicKey.toStringRaw(), key.publicKeyRaw);
  assert.equal(publicKeyRawOf(key.privateKeyDer), key.publicKeyRaw);
  assert.notEqual(generateCustodialKey().privateKeyDer, key.privateKeyDer);
});

test('a preset transaction ID survives freezing a trade transfer', () => {
  const payer = AccountId.fromString('0.0.1001');
  const txId = TransactionId.generate(payer);
  const tx = buildTransfer({
    hbar: [{ accountId: '0.0.2001', amount: -5n }, { accountId: '0.0.1001', amount: 5n }],
    token: { tokenId: '0.0.3001', moves: [{ accountId: '0.0.1001', amount: -7n }, { accountId: '0.0.2001', amount: 7n }] },
  })
    .setTransactionId(txId)
    .setNodeAccountIds([AccountId.fromString('0.0.3')])
    .freeze();
  const parsed = Transaction.fromBytes(tx.toBytes());
  assert.equal(parsed.transactionId?.toString(), txId.toString());
});

test('HCS messages: one chunk to the deployment topic; oversize messages are refused', async () => {
  const { buildTopicMessage, HCS_MAX_MESSAGE_BYTES } = await import('../src/index.ts');
  const message = JSON.stringify({ type: 'round_start', roundId: '1', snapshotCommit: 'ab'.repeat(32) });
  const tx = buildTopicMessage('0.0.4242', message)
    .setTransactionId(TransactionId.generate(AccountId.fromString('0.0.1001')))
    .setNodeAccountIds([AccountId.fromString('0.0.3')])
    .freeze();
  const parsed = Transaction.fromBytes(tx.toBytes()) as InstanceType<typeof import('@hiero-ledger/sdk').TopicMessageSubmitTransaction>;
  assert.equal(parsed.topicId?.toString(), '0.0.4242');
  assert.equal(new TextDecoder().decode(parsed.message!), message);
  assert.throws(() => buildTopicMessage('0.0.4242', 'x'.repeat(HCS_MAX_MESSAGE_BYTES + 1)), RangeError);
});

test('fee schedule updates: an empty list clears the exit tax; the restore carries the 20% fee to POT', () => {
  const cleared = roundTrip(buildFeeScheduleUpdate(TOKEN, []));
  assert.ok(cleared instanceof TokenFeeScheduleUpdateTransaction);
  assert.equal(cleared.tokenId?.toString(), TOKEN);
  assert.equal(cleared.customFees.length, 0);
  const restored = roundTrip(buildFeeScheduleUpdate(TOKEN, exitTaxFees({ collectorId: POT, numerator: 1, denominator: 5 })));
  assert.ok(restored instanceof TokenFeeScheduleUpdateTransaction);
  const fee = restored.customFees[0];
  assert.ok(fee instanceof CustomFractionalFee);
  assert.equal(fee.feeCollectorAccountId?.toString(), POT);
  assert.equal(fee.numerator?.toNumber(), 1);
  assert.equal(fee.denominator?.toNumber(), 5);
});

test('freeze and unfreeze target one account relationship with DIAM', () => {
  const freeze = roundTrip(buildFreeze(TOKEN, PLAYER));
  assert.ok(freeze instanceof TokenFreezeTransaction);
  assert.equal(freeze.tokenId?.toString(), TOKEN);
  assert.equal(freeze.accountId?.toString(), PLAYER);
  const unfreeze = roundTrip(buildUnfreeze(TOKEN, PLAYER));
  assert.ok(unfreeze instanceof TokenUnfreezeTransaction);
  assert.equal(unfreeze.accountId?.toString(), PLAYER);
});

test('mirror IDs convert back to the SDK form, including scheduled transactions', () => {
  assert.equal(fromMirrorTxId('0.0.5-1700000000-000000123'), '0.0.5@1700000000.000000123');
  assert.equal(fromMirrorTxId('0.0.5-1700000000-123', true), '0.0.5@1700000000.000000123?scheduled');
  assert.equal(toMirrorTxId(fromMirrorTxId('0.0.5-1700000000-000000123')), '0.0.5-1700000000-000000123');
  assert.throws(() => fromMirrorTxId('0.0.5@1700000000.1'), /not a mirror transaction ID/);
});

test('token movements: the net change of one account per successful transaction', () => {
  const page = {
    transactions: [
      {
        transaction_id: '0.0.7-1700000100-000000001',
        consensus_timestamp: '1700000101.000000001',
        result: 'SUCCESS',
        token_transfers: [
          { token_id: TOKEN, account: PLAYER, amount: -1000 },
          { token_id: TOKEN, account: HOUSE, amount: 800 },
          { token_id: TOKEN, account: POT, amount: 200 },
        ],
      },
      {
        transaction_id: '0.0.7-1700000090-000000002',
        consensus_timestamp: '1700000091.000000002',
        result: 'INSUFFICIENT_TOKEN_BALANCE',
        token_transfers: [{ token_id: TOKEN, account: PLAYER, amount: -5 }],
      },
      { transaction_id: '0.0.7-1700000080-000000003', consensus_timestamp: '1700000081.000000003', result: 'SUCCESS' },
      {
        transaction_id: '0.0.7-1700000070-000000004',
        consensus_timestamp: '1700000071.000000004',
        result: 'SUCCESS',
        scheduled: true,
        token_transfers: [{ token_id: TOKEN, account: PLAYER, amount: '250' }],
      },
    ],
  };
  assert.deepEqual(tokenMovements(page, PLAYER, TOKEN), [
    { txId: '0.0.7@1700000100.000000001', consensusTs: '1700000101.000000001', units: -1000n },
    { txId: '0.0.7@1700000070.000000004?scheduled', consensusTs: '1700000071.000000004', units: 250n },
  ]);
  assert.deepEqual(tokenMovements(page, HOUSE, '0.0.9999'), []);
});

test('mirrorHbarBalance reads tinybars from the mirror account endpoint; an unknown account is null', async () => {
  // The network no longer answers AccountBalanceQuery, so the Shark's HBAR comes from the mirror.
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/accounts/0.0.404')) return new Response('{"_status":{"messages":[{"message":"Not found"}]}}', { status: 404 });
    return new Response(JSON.stringify({ account: '0.0.5', balance: { balance: 22_000_000_000, timestamp: '1796565400.000000000', tokens: [] } }), { status: 200 });
  }) as typeof fetch;
  try {
    assert.equal(await mirrorHbarBalance('https://mirror.example/api/v1', '0.0.5'), 22_000_000_000n);
    assert.equal(await mirrorHbarBalance('https://mirror.example/api/v1', '0.0.404'), null);
    assert.deepEqual(urls, ['https://mirror.example/api/v1/accounts/0.0.5', 'https://mirror.example/api/v1/accounts/0.0.404']);
  } finally {
    globalThis.fetch = original;
  }
});
