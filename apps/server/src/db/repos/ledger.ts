import type { Db } from '../tx.ts';

export type LedgerKind =
  | 'join'
  | 'buy'
  | 'sell'
  | 'offer_accept'
  | 'lock'
  | 'unlock'
  | 'payout'
  | 'shark_dump'
  | 'shark_buy'
  | 'fee_waive'
  | 'fee_restore';

export interface LedgerEntry {
  tsMs: number;
  txId: string;
  kind: LedgerKind;
  playerId: bigint | null;
  /** From the player's side: + received, − sent. */
  tokenUnits: bigint;
  tinybars: bigint;
  feeUnits: bigint;
  json: Record<string, string | number | boolean | null>;
}

/** Idempotent: recording the same (tx, kind, player) twice inserts once. Returns whether it inserted. */
export async function recordLedger(db: Db, e: LedgerEntry): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into sharkbluff.ledger (ts_ms, tx_id, kind, player_id, token_units, tinybars, fee_units, json)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict on constraint ledger_tx_kind_player_key do nothing`,
    [e.tsMs, e.txId, e.kind, e.playerId, e.tokenUnits, e.tinybars, e.feeUnits, JSON.stringify(e.json)],
  );
  return rowCount === 1;
}

export interface TradeRow {
  id: bigint;
  ts_ms: bigint;
  tx_id: string;
  kind: 'buy' | 'sell';
  player_id: bigint;
  handle: string;
  token_units: bigint;
  tinybars: bigint;
  fee_units: bigint;
  price_after: string | null;
}

/** Newest first. */
export async function recentTrades(db: Db, limit: number): Promise<TradeRow[]> {
  const { rows } = await db.query<TradeRow>(
    `select l.id, l.ts_ms, l.tx_id, l.kind, l.player_id, p.handle, l.token_units, l.tinybars, l.fee_units,
            l.json->>'priceAfterTinybars' as price_after
       from sharkbluff.ledger l join sharkbluff.players p on p.id = l.player_id
      where l.kind in ('buy', 'sell')
      order by l.id desc
      limit $1`,
    [limit],
  );
  return rows;
}

export async function joinTxOf(db: Db, playerId: bigint): Promise<string | null> {
  const { rows } = await db.query<{ tx_id: string }>(
    `select tx_id from sharkbluff.ledger where player_id = $1 and kind = 'join' order by id desc limit 1`,
    [playerId],
  );
  return rows[0]?.tx_id ?? null;
}
