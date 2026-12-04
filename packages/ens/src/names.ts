import { toHex, type Hex } from 'viem';
import { normalize, packetToBytes } from 'viem/ens';

/** ENSIP-15 normalization; throws on invalid names. */
export const normalizeName = (name: string): string => normalize(name);

/** ENSv2 resolvers take DNS-encoded names, not namehashes (ENSv2 app-developer tutorial). */
export const dnsEncode = (name: string): Hex => toHex(packetToBytes(normalize(name)));
