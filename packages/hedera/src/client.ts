import { AccountId, Client, Hbar, type PrivateKey } from '@hiero-ledger/sdk';
import type { HederaNetwork } from './links.ts';

export interface Signer {
  accountId: string;
  privateKey: PrivateKey;
}

/** Cap on any single transaction fee. Token creation with custom fees is the priciest call (~USD 2). */
const MAX_TX_FEE_HBAR = 100;

/**
 * A client whose operator is the fee payer for everything executed through it.
 * One client per payer keeps fee responsibility explicit (PRP §5 "Fee payers").
 */
export function createClient(network: HederaNetwork, payer: Signer): Client {
  if (network !== 'testnet') throw new Error('Shark Bluff runs on Hedera testnet only');
  return Client.forTestnet()
    .setOperator(AccountId.fromString(payer.accountId), payer.privateKey)
    .setDefaultMaxTransactionFee(new Hbar(MAX_TX_FEE_HBAR));
}

export function closeClients(...clients: Array<Client | undefined>): void {
  for (const client of clients) client?.close();
}
