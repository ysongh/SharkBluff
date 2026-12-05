/**
 * PRP §7 ENS text records (pure). The server computes the values; the UI reads
 * them back live from Sepolia and never hard-codes a name, record or stat.
 * Every value is a string (ENSIP-5 text records).
 */
import { tinybarsToHbar } from './units.ts';

export const ENS_KEYS = {
  description: 'description',
  url: 'url',
  role: 'com.sharkbluff.role',
  hedera: 'com.sharkbluff.hedera',
  bestStreakSeconds: 'com.sharkbluff.best_streak_seconds',
  crashesSurvived: 'com.sharkbluff.crashes_survived',
  roundsPlayed: 'com.sharkbluff.rounds_played',
  top3Finishes: 'com.sharkbluff.top3_finishes',
  pnlHbarTotal: 'com.sharkbluff.pnl_hbar_total',
  roundsBeatCrowd: 'com.sharkbluff.rounds_beat_crowd',
  roundsLost: 'com.sharkbluff.rounds_lost',
  /** ENSIP-26 (draft): the entry point that describes an AI agent. */
  agentContext: 'agent-context',
  /** ENSIP-26 (draft): an endpoint for one protocol; `web` here. */
  agentEndpointWeb: 'agent-endpoint[web]',
} as const;

export type EnsRecordKey = (typeof ENS_KEYS)[keyof typeof ENS_KEYS];
export type EnsRole = 'agent' | 'player' | 'bot';
export type EnsRecords = Partial<Record<EnsRecordKey, string>>;

/** `shark.<parent>` and `<handle>.<parent>` (handles are already ENSIP-15 normalized single labels). */
export const SHARK_LABEL = 'shark';
export const subname = (label: string, parent: string): string => `${label}.${parent}`;

const DESCRIPTIONS: Record<EnsRole, string> = {
  agent: 'The Shark: the bluffing AI adversary of Shark Bluff. It trades on Hedera testnet and logs every decision to HCS.',
  player: 'A Shark Bluff player (Hedera testnet, play money).',
  bot: 'A Shark Bluff bot player (Hedera testnet, play money).',
};

/** Written once when a name is created: who it is and which Hedera account it plays with. */
export function profileRecords(p: { role: EnsRole; hederaAccount: string; url: string | null }): EnsRecords {
  return {
    [ENS_KEYS.description]: DESCRIPTIONS[p.role],
    ...(p.url ? { [ENS_KEYS.url]: p.url } : {}),
    [ENS_KEYS.role]: p.role,
    [ENS_KEYS.hedera]: p.hederaAccount,
  };
}

export interface PlayerStats {
  bestStreakSeconds: number;
  crashesSurvived: number;
  roundsPlayed: number;
  top3Finishes: number;
}

/** Updated at every round end (one resolver multicall per name). */
export function playerStatRecords(s: PlayerStats): EnsRecords {
  return {
    [ENS_KEYS.bestStreakSeconds]: String(Math.max(0, Math.floor(s.bestStreakSeconds))),
    [ENS_KEYS.crashesSurvived]: String(s.crashesSurvived),
    [ENS_KEYS.roundsPlayed]: String(s.roundsPlayed),
    [ENS_KEYS.top3Finishes]: String(s.top3Finishes),
  };
}

export interface SharkStats {
  /** Sum of the Shark's per-round PnL, signed. */
  pnlTinybars: bigint;
  roundsBeatCrowd: number;
  roundsLost: number;
}

export function sharkStatRecords(s: SharkStats): EnsRecords {
  const pnl = s.pnlTinybars < 0n ? `-${tinybarsToHbar(-s.pnlTinybars)}` : tinybarsToHbar(s.pnlTinybars);
  return {
    [ENS_KEYS.pnlHbarTotal]: pnl,
    [ENS_KEYS.roundsBeatCrowd]: String(s.roundsBeatCrowd),
    [ENS_KEYS.roundsLost]: String(s.roundsLost),
  };
}

/** ENSIP-26 records for the Shark: what it is and where to watch it. */
export function sharkAgentRecords(p: { hederaAccount: string; topicId: string; url: string | null }): EnsRecords {
  const context =
    'The Shark is the adversary agent in Shark Bluff, a hold-to-earn game on Hedera testnet (play money). ' +
    `It trades from Hedera account ${p.hederaAccount}, pays its own fees, and logs every decision to HCS topic ${p.topicId}. ` +
    'Before a dump or offer sequence it commits a hash of its plan on HCS and reveals the plan afterwards.';
  return {
    [ENS_KEYS.agentContext]: context,
    ...(p.url ? { [ENS_KEYS.agentEndpointWeb]: p.url } : {}),
  };
}
