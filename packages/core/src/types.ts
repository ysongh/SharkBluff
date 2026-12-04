/**
 * Wire types shared by the server and the web app (web imports types only).
 * Token units, tinybars and *_ms timestamps travel as decimal strings (PRP §10).
 */
import type { ForfeitMode } from './forfeit.ts';
import type { LockTier } from './locks.ts';

export type DecimalString = string;

export interface ApiError {
  error: string;
  message: string;
}

export interface EnsInfo {
  /** The planned `<handle>.<parent>` name; registration is asynchronous (PRP §7). */
  name: string | null;
  /** Phase 1 never registers names, so a configured name is always 'pending'. */
  status: 'pending' | 'not-configured';
}

export interface PlayerInfo {
  playerId: string;
  handle: string;
  kind: 'human' | 'bot';
  status: 'creating' | 'ready' | 'failed';
  accountId: string | null;
  accountUrl: string | null;
  startHbar: DecimalString;
  joinTxId: string | null;
  joinTxUrl: string | null;
  ens: EnsInfo;
}

export interface JoinRequest {
  handle: string;
  /** Client-generated UUID, reused when retrying the same join attempt. */
  requestId?: string;
}

export interface JoinResponse {
  status: 'ready' | 'pending';
  /** Server-measured time from request to response, ms. */
  joinMs: number;
  player: PlayerInfo;
}

export interface MeState extends PlayerInfo {
  balance: { diam: DecimalString; hbar: DecimalString };
  streak: { startMs: DecimalString | null; multiplier: string; nextTierAtMs: DecimalString | null };
  /** Points (3 decimals) as of `pointsAtMs`; the client animates with `pointsPerSecond`. */
  points: DecimalString;
  pointsAtMs: DecimalString;
  pointsPerSecond: DecimalString;
  locked: { untilMs: DecimalString; tier: LockTier } | null;
}

export interface RoundInfo {
  id: string;
  status: 'live' | 'cashout' | 'ended';
  startMs: DecimalString;
  endMs: DecimalString;
  roundSeconds: number;
}

export interface MarketInfo {
  tokenId: string | null;
  tokenUrl: string | null;
  /** Spot price per whole DIAM. */
  priceHbar: DecimalString;
  circulatingDiam: DecimalString;
  potDiam: DecimalString;
  tax: { num: number; den: number };
}

export interface ChartPoint {
  atMs: DecimalString;
  priceHbar: DecimalString;
}

export interface TradeEntry {
  id: string;
  kind: 'buy' | 'sell';
  playerId: string;
  handle: string;
  diam: DecimalString;
  hbar: DecimalString;
  taxDiam: DecimalString;
  atMs: DecimalString;
  txId: string;
  txUrl: string;
}

export interface LeaderboardRow {
  playerId: string;
  handle: string;
  kind: 'human' | 'bot';
  diam: DecimalString;
  multiplier: string;
  points: DecimalString;
  pointsPerSecond: DecimalString;
}

export interface GameState {
  serverTimeMs: DecimalString;
  chain: { network: 'testnet'; configured: boolean };
  round: RoundInfo | null;
  market: MarketInfo;
  chart: ChartPoint[];
  trades: TradeEntry[];
  leaderboard: LeaderboardRow[];
  me: MeState | null;
  rules: { forfeitMode: ForfeitMode; minHoldDiam: DecimalString; roundSeconds: number };
}

/** SSE `diff` event: only the sections that changed. */
export interface StateDiff {
  serverTimeMs: DecimalString;
  round?: RoundInfo | null;
  market?: MarketInfo;
  chartPoint?: ChartPoint;
  trade?: TradeEntry;
  leaderboard?: LeaderboardRow[];
  me?: MeState | null;
}

export interface BuyRequest {
  hbar: DecimalString;
  requestId?: string;
}

export interface SellRequest {
  tokens: DecimalString;
  dryRun?: boolean;
  requestId?: string;
}

export interface SellPreview {
  dryRun: true;
  diam: DecimalString;
  taxDiam: DecimalString;
  refundHbar: DecimalString;
  pointsLost: DecimalString;
  /** PRP §4.4 modal text. */
  warning: string;
}

export interface TradeResult {
  kind: 'buy' | 'sell';
  txId: string;
  txUrl: string;
  diam: DecimalString;
  hbar: DecimalString;
  taxDiam: DecimalString;
  pointsLost: DecimalString;
  priceHbar: DecimalString;
  latencyMs: number;
}
