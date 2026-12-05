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
  | 'fee_restore'
  | 'shark_fund'
  | 'hcs_message'
  | 'unlock_schedule'
  | 'external';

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

export type TradeKind = 'buy' | 'sell' | 'shark_dump' | 'shark_buy' | 'offer_accept';

export interface TradeRow {
  id: bigint;
  ts_ms: bigint;
  tx_id: string;
  kind: TradeKind;
  /** null for the Shark's own trades. */
  player_id: bigint | null;
  handle: string | null;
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
       from sharkbluff.ledger l left join sharkbluff.players p on p.id = l.player_id
      where l.kind in ('buy', 'sell', 'shark_dump', 'shark_buy', 'offer_accept')
      order by l.id desc
      limit $1`,
    [limit],
  );
  return rows;
}

/** Price points after each trade that moved the price (oldest first), for the chart and crash detection. */
export async function priceHistory(db: Db, limit: number): Promise<Array<{ ts_ms: bigint; price: string }>> {
  const { rows } = await db.query<{ ts_ms: bigint; price: string }>(
    `select ts_ms, json->>'priceAfterTinybars' as price from sharkbluff.ledger
      where json ? 'priceAfterTinybars' order by id desc limit $1`,
    [limit],
  );
  return rows.reverse();
}

/** Players (of `playerIds`) who sent DIAM between two times (PRP §4.7 survivor rule). */
export async function playersWithOutflow(db: Db, playerIds: bigint[], fromMs: number, toMs: number): Promise<Set<bigint>> {
  if (playerIds.length === 0) return new Set();
  const { rows } = await db.query<{ player_id: bigint }>(
    `select distinct player_id from sharkbluff.ledger
      where (kind in ('sell', 'offer_accept') or (kind = 'external' and token_units < 0))
        and player_id = any($1::bigint[]) and ts_ms >= $2 and ts_ms <= $3`,
    [playerIds.map(String), fromMs, toMs],
  );
  return new Set(rows.map((r) => r.player_id));
}

/** Recent trade directions (for the herd bots): who bought or sold since a time. */
export async function tradesSince(db: Db, sinceMs: number): Promise<Array<{ player_id: bigint | null; kind: TradeKind }>> {
  const { rows } = await db.query<{ player_id: bigint | null; kind: TradeKind }>(
    `select player_id, kind from sharkbluff.ledger
      where kind in ('buy', 'sell', 'shark_dump', 'shark_buy', 'offer_accept') and ts_ms >= $1`,
    [sinceMs],
  );
  return rows;
}

/** Which of these transaction IDs the ledger already has for this player (reconciliation). */
export async function knownTxIds(db: Db, playerId: bigint, txIds: string[]): Promise<Set<string>> {
  if (txIds.length === 0) return new Set();
  const { rows } = await db.query<{ tx_id: string }>(
    'select distinct tx_id from sharkbluff.ledger where player_id = $1 and tx_id = any($2::text[])',
    [playerId, txIds],
  );
  return new Set(rows.map((r) => r.tx_id));
}

export async function joinTxOf(db: Db, playerId: bigint): Promise<string | null> {
  const { rows } = await db.query<{ tx_id: string }>(
    `select tx_id from sharkbluff.ledger where player_id = $1 and kind = 'join' order by id desc limit 1`,
    [playerId],
  );
  return rows[0]?.tx_id ?? null;
}
