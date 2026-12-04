import type { Address } from 'viem';
import { normalize } from 'viem/ens';
import type { EnsPublicClient } from './client.ts';

// Live reads through the Universal Resolver. The UI must never hard-code an ENS value.

export const readText = (client: EnsPublicClient, name: string, key: string): Promise<string | null> =>
  client.getEnsText({ name: normalize(name), key });

export const readAddress = (client: EnsPublicClient, name: string): Promise<Address | null> =>
  client.getEnsAddress({ name: normalize(name) });

/** The resolver that serves `name`: its own, or the closest ancestor's (wildcard). */
export const findResolver = (client: EnsPublicClient, name: string): Promise<Address> =>
  client.getEnsResolver({ name: normalize(name) });
