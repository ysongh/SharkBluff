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
  TokenSupplyType,
  Transaction,
  TransactionId,
  TransferTransaction,
} from '@hiero-ledger/sdk';
import {
  DIAM,
  buildAccountCreate,
  buildDiamTokenCreate,
  buildScheduledUnfreeze,
  buildTransfer,
  exitTaxFees,
  fanOut,
  parsePrivateKey,
  toMirrorTxId,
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
