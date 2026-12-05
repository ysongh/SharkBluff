import type { LockTier } from '@shark-bluff/core';
import type { Db } from '../tx.ts';

export interface PositionRow {
  player_id: bigint;
  token_units: bigint;
  tinybars: bigint;
  /** Lock end (PRP §4.5). Kept after the lock ends: accrual applies the multiplier only before it. */
  frozen_until_ms: bigint | null;
  lock_tier: LockTier | null;
  /** The round the lock was taken in. */
  round_id: bigint | null;
  /** Frozen on Hedera right now: from the confirmed freeze until the confirmed unfreeze. */
  chain_frozen: boolean;
  lock_tx_id: string | null;
  schedule_id: string | null;
  schedule_tx_id: string | null;
  unlock_tx_id: string | null;
  updated_ms: bigint;
}

const COLUMNS =
  'player_id, token_units, tinybars, frozen_until_ms, lock_tier, round_id, chain_frozen, lock_tx_id, schedule_id, schedule_tx_id, unlock_tx_id, updated_ms';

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

/** PRP §4.5: the freeze is confirmed; the lock multiplier applies until `untilMs`. */
export async function setLock(
  db: Db,
  playerId: bigint,
  l: { tier: LockTier; untilMs: number; roundId: bigint; lockTxId: string; nowMs: number },
): Promise<void> {
  await db.query(
    `update sharkbluff.positions
        set chain_frozen = true, frozen_until_ms = $2, lock_tier = $3, round_id = $4, lock_tx_id = $5,
            schedule_id = null, schedule_tx_id = null, unlock_tx_id = null, updated_ms = $6
      where player_id = $1`,
    [playerId, l.untilMs, l.tier, l.roundId, l.lockTxId, l.nowMs],
  );
}

/** Records the scheduled unfreeze of the lock that ends at `untilMs` (and only that lock). */
export async function setSchedule(
  db: Db,
  playerId: bigint,
  s: { untilMs: number; scheduleId: string; scheduleTxId: string },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `update sharkbluff.positions set schedule_id = $3, schedule_tx_id = $4
      where player_id = $1 and frozen_until_ms = $2 and chain_frozen`,
    [playerId, s.untilMs, s.scheduleId, s.scheduleTxId],
  );
  return rowCount === 1;
}

/**
 * The unfreeze is confirmed. An early round end can unfreeze before the lock's
 * planned end, so the lock end moves back to the unfreeze time.
 */
export async function setUnfrozen(db: Db, playerId: bigint, u: { unlockTxId: string; nowMs: number }): Promise<boolean> {
  const { rowCount } = await db.query(
    `update sharkbluff.positions
        set chain_frozen = false, unlock_tx_id = $2, frozen_until_ms = least(frozen_until_ms, $3), updated_ms = $3
      where player_id = $1 and chain_frozen`,
    [playerId, u.unlockTxId, u.nowMs],
  );
  return rowCount === 1;
}

/** Accounts frozen on Hedera, oldest lock end first. */
export async function frozenPositions(db: Db): Promise<PositionRow[]> {
  const { rows } = await db.query<PositionRow>(
    `select ${COLUMNS} from sharkbluff.positions where chain_frozen order by frozen_until_ms`,
  );
  return rows;
}
