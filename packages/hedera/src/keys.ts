import { PrivateKey } from '@hiero-ledger/sdk';

export type KeyType = 'ed25519' | 'ecdsa';

/**
 * Parses a private key from env text. DER-encoded hex is self-describing; raw
 * 32-byte hex is ambiguous, so its type must be given. Errors never echo the key.
 */
export function parsePrivateKey(text: string, type?: KeyType): PrivateKey {
  const hex = text.trim().replace(/^0x/i, '');
  if (/^30[0-9a-f]+$/i.test(hex) && hex.length > 64) return PrivateKey.fromStringDer(hex);
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error('private key must be DER-encoded hex or 32-byte raw hex');
  }
  if (!type) throw new Error('raw hex private key: its type (ed25519 or ecdsa) must be set');
  return type === 'ed25519' ? PrivateKey.fromStringED25519(hex) : PrivateKey.fromStringECDSA(hex);
}

/** New custodial/system keys are ED25519 (PRP §5). */
export const generateEd25519Key = (): PrivateKey => PrivateKey.generateED25519();

export interface CustodialKey {
  /** DER hex. Encrypt before storing; never log or return it. */
  privateKeyDer: string;
  /** Raw hex public key (mirror node `account.publickey` lookups). */
  publicKeyRaw: string;
}

/** A new ED25519 key for a custodial player account, as strings. */
export function generateCustodialKey(): CustodialKey {
  const key = PrivateKey.generateED25519();
  return { privateKeyDer: key.toStringDer(), publicKeyRaw: key.publicKey.toStringRaw() };
}

/** Raw hex public key of a DER private key (to check a decrypted key belongs to its row). */
export const publicKeyRawOf = (privateKeyDer: string): string => parsePrivateKey(privateKeyDer).publicKey.toStringRaw();
