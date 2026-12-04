import { createPublicClient, createWalletClient, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

/**
 * ENS on Sepolia only (AGENTS.md). Sepolia runs ENSv2: reads go through the
 * Universal Resolver configured in viem's chain definition, never a hard-coded address.
 */
export const ENS_CHAIN = sepolia;

export function ensPublicClient(rpcUrl?: string) {
  return createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
}

export function ensWalletClient(rpcUrl: string, privateKey: Hex) {
  return createWalletClient({
    account: privateKeyToAccount(privateKey),
    chain: sepolia,
    transport: http(rpcUrl),
  });
}

export type EnsPublicClient = ReturnType<typeof ensPublicClient>;
export type EnsWalletClient = ReturnType<typeof ensWalletClient>;

export const etherscanTx = (hash: Hex): string => `https://sepolia.etherscan.io/tx/${hash}`;
