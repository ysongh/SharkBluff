// Offline checks of the records transaction: calldata and the write-ahead hash.
// Nothing is sent to Sepolia here; the S5 spike and `pnpm ens:setup` do that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, keccak256, parseTransaction, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { dnsEncode, encodeRecordsCall, permissionedResolverAbi } from '../src/index.ts';

const RESOLVER = '0x1111111111111111111111111111111111111111';

test('one multicall carries every setText for one name', () => {
  const records = { 'com.sharkbluff.role': 'player', 'com.sharkbluff.rounds_played': '3' };
  const data = encodeRecordsCall('alice.sharkbluff.eth', records);
  const outer = decodeFunctionData({ abi: permissionedResolverAbi, data });
  assert.equal(outer.functionName, 'multicall');
  const inner = (outer.args[0] as readonly Hex[]).map((call) => decodeFunctionData({ abi: permissionedResolverAbi, data: call }));
  assert.deepEqual(
    inner.map((c) => c.args),
    [
      [dnsEncode('alice.sharkbluff.eth'), 'com.sharkbluff.role', 'player'],
      [dnsEncode('alice.sharkbluff.eth'), 'com.sharkbluff.rounds_played', '3'],
    ],
  );
});

test('the hash of a signed transaction is known before it is sent (write-ahead)', async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const data = encodeRecordsCall('shark.sharkbluff.eth', { 'com.sharkbluff.role': 'agent' });
  const serialized = await account.signTransaction({
    chainId: sepolia.id,
    type: 'eip1559',
    to: RESOLVER,
    data,
    nonce: 7,
    gas: 200_000n,
    maxFeePerGas: 2_000_000_000n,
    maxPriorityFeePerGas: 1_000_000_000n,
  });
  const tx = parseTransaction(serialized);
  assert.equal(tx.to, RESOLVER);
  assert.equal(tx.data, data);
  assert.equal(tx.nonce, 7);
  assert.equal(tx.chainId, sepolia.id, 'Sepolia only');
  assert.match(keccak256(serialized), /^0x[0-9a-f]{64}$/);
});
