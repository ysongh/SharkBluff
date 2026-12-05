/**
 * Player badges (PRP §3: "player subnames show their badges"), derived from the
 * ENS text records read live from Sepolia. The records are the source; this
 * only formats them.
 */
import type { EnsRecordKey } from '@shark-bluff/core';

export const PLAYER_KEYS = [
  'com.sharkbluff.best_streak_seconds',
  'com.sharkbluff.crashes_survived',
  'com.sharkbluff.rounds_played',
  'com.sharkbluff.top3_finishes',
] as const satisfies readonly EnsRecordKey[];

export const SHARK_KEYS = [
  'description',
  'com.sharkbluff.role',
  'com.sharkbluff.hedera',
  'com.sharkbluff.pnl_hbar_total',
  'com.sharkbluff.rounds_beat_crowd',
  'com.sharkbluff.rounds_lost',
  'agent-context',
  'agent-endpoint[web]',
] as const satisfies readonly EnsRecordKey[];

export interface Badge {
  icon: string;
  label: string;
}

const count = (value: string | null | undefined): number => {
  const n = Number(value);
  return value != null && value !== '' && Number.isInteger(n) && n >= 0 ? n : 0;
};

const duration = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function playerBadges(values: Partial<Record<EnsRecordKey, string | null>>): Badge[] {
  const badges: Badge[] = [];
  const top3 = count(values['com.sharkbluff.top3_finishes']);
  const crashes = count(values['com.sharkbluff.crashes_survived']);
  const streak = count(values['com.sharkbluff.best_streak_seconds']);
  const rounds = count(values['com.sharkbluff.rounds_played']);
  if (top3 > 0) badges.push({ icon: '🏆', label: `Top 3 × ${top3}` });
  if (crashes > 0) badges.push({ icon: '🌊', label: `Survived ${plural(crashes, 'crash', 'crashes')}` });
  if (streak >= 60) badges.push({ icon: '💎', label: `Best streak ${duration(streak)}` });
  if (rounds > 0) badges.push({ icon: '🎮', label: plural(rounds, 'round', 'rounds') });
  return badges;
}
