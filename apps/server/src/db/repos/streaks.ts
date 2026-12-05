import type { StreakState } from '@shark-bluff/core';
import type { Db } from '../tx.ts';
import { toMs } from '../../lib/util.ts';

interface StreakRow {
  player_id: bigint;
  streak_start_ms: bigint | null;
  unpaid_points: bigint;
  last_settled_ms: bigint;
  best_streak_s: bigint;
}

const toState = (row: StreakRow): StreakState => ({
  streakStartMs: toMs(row.streak_start_ms),
  unpaidMp: row.unpaid_points,
  lastSettledMs: toMs(row.last_settled_ms)!,
  bestStreakMs: Number(row.best_streak_s) * 1000,
});

const COLUMNS = 'player_id, streak_start_ms, unpaid_points, last_settled_ms, best_streak_s';

export async function streakOf(
  db: Db,
  playerId: bigint,
  roundId: bigint,
  opts: { forUpdate?: boolean } = {},
): Promise<StreakState | null> {
  const { rows } = await db.query<StreakRow>(
    `select ${COLUMNS} from sharkbluff.streaks where player_id = $1 and round_id = $2${opts.forUpdate ? ' for update' : ''}`,
    [playerId, roundId],
  );
  return rows[0] ? toState(rows[0]) : null;
}

export async function saveStreak(db: Db, playerId: bigint, roundId: bigint, s: StreakState): Promise<void> {
  await db.query(
    `insert into sharkbluff.streaks (player_id, round_id, streak_start_ms, unpaid_points, last_settled_ms, best_streak_s)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (player_id, round_id) do update set
       streak_start_ms = excluded.streak_start_ms,
       unpaid_points = excluded.unpaid_points,
       last_settled_ms = excluded.last_settled_ms,
       best_streak_s = greatest(sharkbluff.streaks.best_streak_s, excluded.best_streak_s)`,
    [playerId, roundId, s.streakStartMs, s.unpaidMp, s.lastSettledMs, Math.floor(s.bestStreakMs / 1000)],
  );
}

export async function streaksOfRound(db: Db, roundId: bigint): Promise<Map<bigint, StreakState>> {
  const { rows } = await db.query<StreakRow>(`select ${COLUMNS} from sharkbluff.streaks where round_id = $1`, [roundId]);
  return new Map(rows.map((row) => [row.player_id, toState(row)]));
}

/** PRP §4.7: one more crash survived this round. */
export async function incrementCrashesSurvived(db: Db, playerId: bigint, roundId: bigint): Promise<void> {
  await db.query(
    'update sharkbluff.streaks set crashes_survived = crashes_survived + 1 where player_id = $1 and round_id = $2',
    [playerId, roundId],
  );
}
