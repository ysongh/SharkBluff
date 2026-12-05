import { TransactionReceiptNotFoundError, encodeFunctionData, keccak256, type Address, type Hex } from 'viem';
import type { EnsPublicClient, EnsWalletClient } from './client.ts';
import { dnsEncode } from './names.ts';

/**
 * ENSv2 Permissioned Resolver write functions, as given in the ENS docs
 * (docs.ens.domains/ensv2/tutorial-app-developers): setText takes a DNS-encoded
 * name and needs ROLE_SET_TEXT; multicall batches several writes.
 */
export const permissionedResolverAbi = [
  {
    type: 'function',
    name: 'setText',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'name', type: 'bytes' },
      { name: 'key', type: 'string' },
      { name: 'value', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'multicall',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'data', type: 'bytes[]' }],
    outputs: [{ name: 'results', type: 'bytes[]' }],
  },
] as const;

export function encodeSetTexts(name: string, records: Record<string, string>): Hex[] {
  const dnsName = dnsEncode(name);
  return Object.entries(records).map(([key, value]) =>
    encodeFunctionData({ abi: permissionedResolverAbi, functionName: 'setText', args: [dnsName, key, value] }),
  );
}

/**
 * Writes all records for one name in a single resolver multicall (PRP §7).
 * Simulates first, so a missing role fails as a revert without spending gas.
 */
export async function setTextRecords(p: {
  publicClient: EnsPublicClient;
  walletClient: EnsWalletClient;
  resolver: Address;
  name: string;
  records: Record<string, string>;
}): Promise<Hex> {
  const { request } = await p.publicClient.simulateContract({
    account: p.walletClient.account,
    address: p.resolver,
    abi: permissionedResolverAbi,
    functionName: 'multicall',
    args: [encodeSetTexts(p.name, p.records)],
  });
  return p.walletClient.writeContract(request);
}

/** Calldata for one resolver `multicall` holding every setText for `name`. */
export function encodeRecordsCall(name: string, records: Record<string, string>): Hex {
  return encodeFunctionData({ abi: permissionedResolverAbi, functionName: 'multicall', args: [encodeSetTexts(name, records)] });
}

export interface SignedRecordsTx {
  /** keccak256 of the signed transaction: its transaction hash, known before it is sent. */
  hash: Hex;
  serialized: Hex;
  nonce: number;
}

/**
 * Write-ahead for Sepolia, like the Hedera side (AGENTS.md: persist the
 * transaction ID before submitting). Simulates first, so a missing
 * ROLE_SET_TEXT reverts here without spending gas, then builds and signs the
 * transaction locally. The caller stores `hash` (and the signed bytes), then
 * broadcasts, and recovers an uncertain send from the receipt.
 */
export async function signRecordsTx(p: {
  publicClient: EnsPublicClient;
  walletClient: EnsWalletClient;
  resolver: Address;
  name: string;
  records: Record<string, string>;
}): Promise<SignedRecordsTx> {
  const calls = encodeSetTexts(p.name, p.records);
  await p.publicClient.simulateContract({
    account: p.walletClient.account,
    address: p.resolver,
    abi: permissionedResolverAbi,
    functionName: 'multicall',
    args: [calls],
  });
  const request = await p.walletClient.prepareTransactionRequest({
    account: p.walletClient.account,
    chain: p.walletClient.chain,
    to: p.resolver,
    data: encodeRecordsCall(p.name, p.records),
  });
  const serialized = await p.walletClient.signTransaction(request);
  return { hash: keccak256(serialized), serialized, nonce: request.nonce };
}

/** Broadcasts a signed transaction. Re-sending the same bytes is harmless: same hash, mined once. */
export async function broadcastTx(publicClient: EnsPublicClient, serialized: Hex): Promise<Hex> {
  return publicClient.sendRawTransaction({ serializedTransaction: serialized });
}

/** The mined outcome of a transaction, or null while it is not in a block. */
export async function txStatus(publicClient: EnsPublicClient, hash: Hex): Promise<'success' | 'reverted' | null> {
  try {
    return (await publicClient.getTransactionReceipt({ hash })).status;
  } catch (err) {
    if (err instanceof TransactionReceiptNotFoundError) return null;
    throw err;
  }
}
