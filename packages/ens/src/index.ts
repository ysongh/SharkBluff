export * from './client.ts';
export * from './names.ts';
export * from './read.ts';
export * from './records.ts';

// viem types that callers need for signatures; all ENS calls still go through this package.
export type { Address, Hex } from 'viem';
