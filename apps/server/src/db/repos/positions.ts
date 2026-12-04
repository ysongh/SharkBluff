import type { LockTier } from '@shark-bluff/core';
import type { Db } from '../tx.ts';

export interface PositionRow {
  player_id: bigint;
  token_units: bigint;
  tinybars: bigint;
  frozen_until_ms: bigint | null;
  lock_tier: LockTier | null;
}

const COLUMNS = 'player_id, token_units, tinybars, frozen_until_ms, lock_tier';

export async function insertPosition(db: Db, playerId: bigint, tinybars: bigint, nowMs: number): Promise<void> {
  await db.query(
    `insert into sharkbluff.positions (player_id, token_units, tinybars, updated_ms) values ($1, 0, $2, $3)
     on conflict (player_id) do nothing`,
    [playerId, tinybars, nowMs],
  );
}

export async function positionOf(db: Db, playerId: bigint, opts: { forUpdate?: boolean } = {}): Promise<PositionRow | null> {
  const { rows } = await db.query<PositionRow>(
    `select ${COLUMNS} from sharkbluff.positions where player_id = $1${opts.forUpdate ? ' for update' : ''}`,
    [playerId],
  );
  return rows[0] ?? null;
}

export async function setBalances(
  db: Db,
  playerId: bigint,
  b: { tokenUnits: bigint; tinybars: bigint; nowMs: number },
): Promise<void> {
  await db.query(
    'update sharkbluff.positions set token_units = $2, tinybars = $3, updated_ms = $4 where player_id = $1',
    [playerId, b.tokenUnits, b.tinybars, b.nowMs],
  );
}

export async function allPositions(db: Db): Promise<PositionRow[]> {
  const { rows } = await db.query<PositionRow>(`select ${COLUMNS} from sharkbluff.positions order by player_id`);
  return rows;
}
