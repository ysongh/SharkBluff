import { encodeFunctionData, type Address, type Hex } from 'viem';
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
