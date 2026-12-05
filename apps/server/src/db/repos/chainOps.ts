import type { Db } from '../tx.ts';

export type ChainOpKind =
  | 'account_create'
  | 'buy'
  | 'sell'
  | 'offer_accept'
  | 'shark_dump'
  | 'shark_buy'
  | 'fund'
  | 'hcs_message';
export type ChainOpStatus = 'pending' | 'success' | 'failed' | 'unknown';

/** JSON-safe: bigints are stored as decimal strings. */
export type OpJson = Record<string, string | number | boolean | null>;

export interface ChainOpRow {
  id: bigint;
  kind: ChainOpKind;
  status: ChainOpStatus;
  player_id: bigint | null;
  tx_id: string;
  request_id: string | null;
  request_json: OpJson;
  result_json: OpJson | null;
  error: string | null;
  created_ms: bigint;
}

const COLUMNS = 'id, kind, status, player_id, tx_id, request_id, request_json, result_json, error, created_ms';

/** Written (and committed) BEFORE the transaction is submitted. */
export async function insertOp(
  db: Db,
  op: { kind: ChainOpKind; playerId: bigint | null; txId: string; requestId: string | null; request: OpJson; nowMs: number },
): Promise<bigint> {
  const { rows } = await db.query<{ id: bigint }>(
    `insert into sharkbluff.chain_ops (kind, player_id, tx_id, request_id, request_json, created_ms, updated_ms)
     values ($1, $2, $3, $4, $5, $6, $6) returning id`,
    [op.kind, op.playerId, op.txId, op.requestId, JSON.stringify(op.request), op.nowMs],
  );
  return rows[0]!.id;
}

/** Moves an op out of pending/unknown. A finished op is never rewritten. */
export async function finishOp(
  db: Db,
  id: bigint,
  f: { status: Exclude<ChainOpStatus, 'pending'>; result?: OpJson | null; error?: string | null; nowMs: number },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `update sharkbluff.chain_ops set status = $2, result_json = $3, error = $4, updated_ms = $5
      where id = $1 and status in ('pending', 'unknown')`,
    [id, f.status, f.result ? JSON.stringify(f.result) : null, f.error ?? null, f.nowMs],
  );
  return rowCount === 1;
}

export async function opByRequestId(db: Db, requestId: string): Promise<ChainOpRow | null> {
  const { rows } = await db.query<ChainOpRow>(`select ${COLUMNS} from sharkbluff.chain_ops where request_id = $1`, [requestId]);
  return rows[0] ?? null;
}

export async function opById(db: Db, id: bigint, opts: { forUpdate?: boolean } = {}): Promise<ChainOpRow | null> {
  const { rows } = await db.query<ChainOpRow>(
    `select ${COLUMNS} from sharkbluff.chain_ops where id = $1${opts.forUpdate ? ' for update' : ''}`,
    [id],
  );
  return rows[0] ?? null;
}

/** Ops whose outcome is not known yet, oldest first. */
export async function openOps(db: Db, createdBeforeMs: number): Promise<ChainOpRow[]> {
  const { rows } = await db.query<ChainOpRow>(
    `select ${COLUMNS} from sharkbluff.chain_ops
      where status in ('pending', 'unknown') and created_ms < $1 order by created_ms limit 50`,
    [createdBeforeMs],
  );
  return rows;
}

export async function latestOpOf(db: Db, playerId: bigint, kind: ChainOpKind): Promise<ChainOpRow | null> {
  const { rows } = await db.query<ChainOpRow>(
    `select ${COLUMNS} from sharkbluff.chain_ops where player_id = $1 and kind = $2 order by id desc limit 1`,
    [playerId, kind],
  );
  return rows[0] ?? null;
}
