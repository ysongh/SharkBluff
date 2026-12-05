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
  /** Open Shark offers to this player (PRP §6). */
  offers: OfferInfo[];
}

export interface OfferInfo {
  id: string;
  diam: DecimalString;
  /** Per whole DIAM. */
  priceHbar: DecimalString;
  /** What the player receives for all of it. */
  totalHbar: DecimalString;
  /** The 20% exit tax POT takes out of the DIAM sent. */
  taxDiam: DecimalString;
  expiresMs: DecimalString;
}

export type SharkFeedKind = 'fund' | 'plan' | 'dump' | 'buy' | 'rumor' | 'offer' | 'reveal' | 'wait';

export interface SharkFeedEntry {
  id: string;
  atMs: DecimalString;
  kind: SharkFeedKind;
  text: string;
  /** The Hedera transaction behind it: a trade, or the HCS message that logged it. */
  txId: string | null;
  txUrl: string | null;
}

export interface SharkInfo {
  accountId: string;
  accountUrl: string;
  mode: 'scripted' | 'llm';
  hbar: DecimalString;
  diam: DecimalString;
  /** Signed: HBAR_now + tokens × p_now − baseline. */
  pnlHbar: DecimalString;
  baselineHbar: DecimalString | null;
  /** Newest first. */
  feed: SharkFeedEntry[];
}

export interface EventsInfo {
  topicId: string | null;
  topicUrl: string | null;
  /** PRP §4.6: the times stay hidden; only the commit's prefix is shown until round end. */
  snapshot: { commitPrefix: string; total: number; fired: number; revealed: boolean } | null;
  /** PRP §4.7: the open crash window, if any. */
  crash: { startMs: DecimalString; endsAtMs: DecimalString; dropPct: string } | null;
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
  /** 'offer': a player accepted a Shark offer. Shark trades are 'buy'/'sell' with playerId null. */
  kind: 'buy' | 'sell' | 'offer';
  playerId: string | null;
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
  shark: SharkInfo | null;
  events: EventsInfo;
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
  shark?: SharkInfo | null;
  events?: EventsInfo;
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
  kind: 'buy' | 'sell' | 'offer_accept';
  txId: string;
  txUrl: string;
  diam: DecimalString;
  hbar: DecimalString;
  taxDiam: DecimalString;
  pointsLost: DecimalString;
  priceHbar: DecimalString;
  latencyMs: number;
}
