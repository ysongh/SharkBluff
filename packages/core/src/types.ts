/**
 * Wire types shared by the server and the web app (web imports types only).
 * Token units, tinybars and *_ms timestamps travel as decimal strings (PRP §10).
 */
import type { ForfeitMode } from './forfeit.ts';
import type { LockTier } from './locks.ts';
import type { PlanIntent, SharkPlan } from './shark.ts';

export type DecimalString = string;

export interface ApiError {
  error: string;
  message: string;
}

export interface EnsInfo {
  /** `<handle>.<parent>`; its records are written asynchronously, never during the join (PRP §7). */
  name: string | null;
  /**
   * 'active': records confirmed on Sepolia; 'pending': queued or in flight (or ENS writes are not
   * configured on this server, see GameState.ens); 'failed': the last write failed.
   */
  status: 'pending' | 'active' | 'failed' | 'not-configured';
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
  /** PRP §4.5: shown while the lock runs and until Hedera has unfrozen the account. */
  locked: LockInfo | null;
  /** Open Shark offers to this player (PRP §6). */
  offers: OfferInfo[];
  /** PRP §4.8: the Shark's real intent, sent only to loyal holders (streak ≥ 2.0x) while its plan runs. */
  tip: TipInfo | null;
  /** This player's share of the pot in the latest settled round (PRP §4.9). */
  payout: PayoutInfo | null;
  /** The last confirmed ENS records transaction for this player's name (Sepolia Etherscan). */
  ensTxUrl: string | null;
}

export interface LockInfo {
  tier: LockTier;
  untilMs: DecimalString;
  multiplier: string;
  /** Still frozen on Hedera: true from the freeze until the unfreeze is confirmed. */
  frozen: boolean;
  freezeTxId: string | null;
  freezeTxUrl: string | null;
  /** The long-term schedule that unfreezes the account at untilMs; null if the server unfreezes it instead. */
  scheduleId: string | null;
  scheduleUrl: string | null;
  /** The unfreeze itself: the scheduled transaction, or the server's fallback unfreeze. */
  unfreezeTxId: string | null;
  unfreezeTxUrl: string | null;
}

export interface LockRequest {
  tier: LockTier;
}

export interface LockResult {
  tier: LockTier;
  untilMs: DecimalString;
  multiplier: string;
  freezeTxId: string;
  freezeTxUrl: string;
  scheduleId: string | null;
  scheduleUrl: string | null;
  unfreezeTxId: string | null;
  unfreezeTxUrl: string | null;
  /** 'timer': scheduling failed, so the server unfreezes at untilMs (PRP §4.5 fallback). */
  unlockMode: 'scheduled' | 'timer';
}

export interface TipInfo {
  planId: string;
  intent: PlanIntent;
  /** PRP §4.8 text, e.g. "Shark shakeout — it plans to buy back within ~45s". */
  text: string;
  atMs: DecimalString;
  /** When the plan is revealed on HCS, so the tip can be checked against its commit. */
  revealAtMs: DecimalString;
}

export interface PayoutInfo {
  roundId: string;
  points: DecimalString;
  diam: DecimalString;
  /** 'none': the share rounded down to 0 DIAM. */
  status: 'pending' | 'paid' | 'failed' | 'none';
  txId: string | null;
  txUrl: string | null;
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
  /** `shark.<parent>` when an ENS parent is configured; its records are read live from Sepolia. */
  ensName: string | null;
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
  /** When accrual stops: the planned end, or the actual end if the round was ended early. */
  endMs: DecimalString;
  roundSeconds: number;
  /** PRP §4.9: sells pay no exit tax until this time; null when no cash-out window is open. */
  cashoutEndsMs: DecimalString | null;
  /** Set once final points and the payouts are computed. */
  result: RoundResult | null;
}

export interface RoundResult {
  potDiam: DecimalString;
  /** sha256 of the payout list posted on HCS (`round_end`). */
  payoutHash: string;
  /** Players who share the pot, and how many transfers have been confirmed. */
  winners: number;
  paid: number;
  payoutsDone: boolean;
  sharkPnlHbar: DecimalString | null;
}

export interface MarketInfo {
  tokenId: string | null;
  tokenUrl: string | null;
  /** Spot price per whole DIAM. */
  priceHbar: DecimalString;
  circulatingDiam: DecimalString;
  potDiam: DecimalString;
  tax: { num: number; den: number };
  /** PRP §4.9: true while the token's custom fee is cleared (the cash-out window). */
  taxWaived: boolean;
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
  /** PRP §7: names are derived from `parent`; `writes` is false when this server cannot write records. */
  ens: { parent: string | null; writes: boolean };
  rules: {
    forfeitMode: ForfeitMode;
    minHoldDiam: DecimalString;
    roundSeconds: number;
    /** Lock tiers for the current round length (PRP §4.5). */
    lockTiers: Array<{ tier: LockTier; durationMs: number; multiplier: string }>;
    /** A lock must end this long before the round ends. */
    cashoutBufferSeconds: number;
    cashoutSeconds: number;
  };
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

/** One HCS message of a round, as the server recorded it (the Verify page re-reads it from the mirror). */
export interface VerifyMessage {
  seq: string | null;
  type: string;
  json: Record<string, unknown>;
  txId: string;
  txUrl: string;
  consensusTs: string | null;
}

export interface VerifyPayout {
  playerId: string;
  handle: string;
  accountId: string;
  /** Final millipoints, exact. */
  pointsMp: DecimalString;
  units: DecimalString;
  status: 'pending' | 'paid' | 'failed' | 'none';
  txId: string | null;
  txUrl: string | null;
}

export interface VerifyPlan {
  planId: string;
  commit: string;
  commitTxId: string | null;
  /** null until revealed on HCS: an unrevealed plan's contents are never served. */
  reveal: SharkPlan | null;
  revealTxId: string | null;
}

/** GET /api/rounds/:id/verify (PRP §9): commits, reveals, HCS messages and payouts. */
export interface VerifyResponse {
  round: RoundInfo;
  topicId: string | null;
  topicUrl: string | null;
  /** The public mirror node REST base URL, so the browser can re-read the topic itself. */
  mirrorUrl: string | null;
  snapshot: {
    commit: string | null;
    /** null until revealed at round end. */
    reveal: { roundId: string; times: number[]; salt: string } | null;
  };
  plans: VerifyPlan[];
  payouts: { potUnits: DecimalString | null; hash: string | null; lines: VerifyPayout[] };
  messages: VerifyMessage[];
}
