import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM sealing for custodial private keys (PRP §5). The key comes from
 * ENCRYPTION_KEY in the server environment and never touches the database.
 * Format: v1:<iv>:<tag>:<ciphertext>, base64url parts, 12-byte IV, 16-byte tag.
 * The AAD binds each ciphertext to its row, so sealed values cannot be swapped.
 */
const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class KeyBox {
  readonly #key: Buffer;

  constructor(hexKey: string) {
    if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes)');
    this.#key = Buffer.from(hexKey, 'hex');
  }

  seal(plaintext: string, aad: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join(':');
  }

  /** Throws a generic error on any tampering, wrong key or wrong AAD (no details, no plaintext). */
  open(sealed: string, aad: string): string {
    const [version, iv, tag, ciphertext, extra] = sealed.split(':');
    if (version !== VERSION || !iv || !tag || !ciphertext || extra !== undefined) {
      throw new Error('sealed value has an unknown format');
    }
    const ivBytes = Buffer.from(iv, 'base64url');
    const tagBytes = Buffer.from(tag, 'base64url');
    if (ivBytes.length !== IV_BYTES || tagBytes.length !== TAG_BYTES) throw new Error('sealed value has an unknown format');
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.#key, ivBytes, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(tagBytes);
      return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw new Error('sealed value failed authentication');
    }
  }
}

/** AAD for a player's key: their public key, which is stored next to the ciphertext. */
export const playerKeyAad = (publicKeyRaw: string): string => `sharkbluff:player-key:v1:${publicKeyRaw}`;
