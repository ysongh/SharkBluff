/**
 * Builds the wire state (GET /api/state, SSE). Only whitelisted fields are
 * copied into responses: encrypted keys and session hashes are never loaded here.
 */
import {
  formatPoints,
  formatUnits,
  nextTierAtMs,
  pointsPerSecond,
  quoteOfferAccept,
  type EventsInfo,
  type GameState,
  type OfferInfo,
  type LeaderboardRow,
  type MeState,
  type PlayerInfo,
  type StateDiff,
  type StreakState,
  type TradeEntry,
} from '@shark-bluff/core';
import { hashscan } from '@shark-bluff/hedera';
import { latestOpOf } from '../db/repos/chainOps.ts';
import { openOffersOf } from '../db/repos/offers.ts';
import { joinTxOf, recentTrades, type TradeRow } from '../db/repos/ledger.ts';
import { playerById, readyPlayers, type PlayerRow } from '../db/repos/players.ts';
import { allPositions, positionOf, type PositionRow } from '../db/repos/positions.ts';
import { streaksOfRound } from '../db/repos/streaks.ts';
import { diam, hbar, ms, toMs } from '../lib/util.ts';
import { activeLock, liveScore } from './accrual.ts';
import type { SharkService } from '../shark/service.ts';
import type { Change } from './bus.ts';
import type { Crashes } from './crashes.ts';
import type { GameDeps } from './deps.ts';
import type { Snapshots } from './snapshots.ts';

const LEADERBOARD_SIZE = 20;
const TRADES_SHOWN = 25;

const multiplierText = (hundredths: number) => formatUnits(BigInt(hundredths), 2);

export function playerInfo(p: PlayerRow, joinTxId: string | null): PlayerInfo {
  return {
    playerId: p.id.toString(),
    handle: p.handle,
    kind: p.kind,
    status: p.status,
    accountId: p.account_id,
    accountUrl: p.account_id ? hashscan.account('testnet', p.account_id) : null,
    startHbar: hbar(p.start_tinybars),
    joinTxId,
    joinTxUrl: joinTxId ? hashscan.transaction('testnet', joinTxId) : null,
    ens: p.ens_name ? { name: p.ens_name, status: 'pending' } : { name: null, status: 'not-configured' },
  };
}

export function tradeEntry(t: TradeRow): TradeEntry {
  const kind = t.kind === 'offer_accept' ? 'offer' : t.kind === 'buy' || t.kind === 'shark_buy' ? 'buy' : 'sell';
  return {
    id: t.tx_id,
    kind,
    playerId: t.player_id?.toString() ?? null,
    handle: t.handle ?? 'Shark',
    diam: diam(t.token_units < 0n ? -t.token_units : t.token_units),
    hbar: hbar(t.tinybars < 0n ? -t.tinybars : t.tinybars),
    taxDiam: diam(t.fee_units),
    atMs: ms(t.ts_ms),
    txId: t.tx_id,
    txUrl: hashscan.transaction('testnet', t.tx_id),
  };
}

interface Snapshot {
  leaderboard: LeaderboardRow[];
  trades: TradeEntry[];
}

export class StateService {
  /** One leaderboard computation per change, shared by every SSE connection. */
  readonly #perChange = new WeakMap<Change, Promise<Snapshot>>();

  /** Set once the event services exist (they are built after this one). */
  sources: { snapshots?: Snapshots; crashes?: Crashes; shark?: SharkService } = {};

  constructor(private readonly d: GameDeps) {}

  events(): EventsInfo {
    const chain = this.d.chain;
    return {
      topicId: chain?.topicId ?? null,
      topicUrl: chain ? hashscan.topic('testnet', chain.topicId) : null,
      snapshot: this.sources.snapshots?.info(this.d.rounds.display) ?? null,
      crash: this.sources.crashes?.info() ?? null,
    };
  }

  async #offers(playerId: bigint, now: number): Promise<OfferInfo[]> {
    return (await openOffersOf(this.d.pool, playerId, now)).map((o) => {
      const quote = quoteOfferAccept({ units: o.tokens, priceTinybarsPerToken: o.price, tax: this.d.game.tax });
      return {
        id: o.id.toString(),
        diam: diam(o.tokens),
        priceHbar: hbar(o.price),
        totalHbar: hbar(quote.playerReceivesTinybars),
        taxDiam: diam(quote.taxUnits),
        expiresMs: ms(o.expires_ms),
      };
    });
  }

  async playerInfoOf(p: PlayerRow): Promise<PlayerInfo> {
    const joinTx = p.status === 'ready' ? await joinTxOf(this.d.pool, p.id) : null;
    const pendingTx = joinTx ?? (await latestOpOf(this.d.pool, p.id, 'account_create'))?.tx_id ?? null;
    return playerInfo(p, pendingTx);
  }

  async snapshot(): Promise<Snapshot> {
    const now = this.d.now();
    const round = this.d.rounds.display;
    const [players, positions, streaks, trades] = await Promise.all([
      readyPlayers(this.d.pool),
      allPositions(this.d.pool),
      round ? streaksOfRound(this.d.pool, round.id) : Promise.resolve(new Map<bigint, StreakState>()),
      recentTrades(this.d.pool, TRADES_SHOWN),
    ]);
    const byPlayer = new Map(positions.map((p) => [p.player_id, p]));
    const rows = players
      .map((player) => {
        const position = byPlayer.get(player.id) ?? null;
        const score = liveScore(streaks.get(player.id), round, position, now);
        const units = position?.token_units ?? 0n;
        return { player, units, score };
      })
      .filter((r) => r.units > 0n || r.score.points > 0n)
      .sort((a, b) =>
        a.score.points !== b.score.points
          ? a.score.points > b.score.points
            ? -1
            : 1
          : a.units !== b.units
            ? a.units > b.units
              ? -1
              : 1
            : Number(a.player.id - b.player.id),
      )
      .slice(0, LEADERBOARD_SIZE);
    return {
      leaderboard: rows.map(({ player, units, score }) => ({
        playerId: player.id.toString(),
        handle: player.handle,
        kind: player.kind,
        diam: diam(units),
        multiplier: multiplierText(score.streakStartMs == null ? 100 : score.multiplier),
        points: formatPoints(score.points),
        pointsPerSecond: score.streakStartMs == null ? '0' : pointsPerSecond(units, score.multiplier),
      })),
      trades: trades.map(tradeEntry),
    };
  }

  async me(playerId: bigint): Promise<MeState | null> {
    const player = await playerById(this.d.pool, playerId);
    if (!player || player.status === 'failed') return null;
    const now = this.d.now();
    const round = this.d.rounds.display;
    const position = await positionOf(this.d.pool, playerId);
    const streaks = round ? await streaksOfRound(this.d.pool, round.id) : new Map<bigint, StreakState>();
    const score = liveScore(streaks.get(playerId), round, position, now);
    const units = position?.token_units ?? 0n;
    const lock = position ? activeLock(position, now) : null;
    const live = round?.status === 'live' && now < toMs(round.end_ms)!;
    const roundSeconds = round ? this.d.rounds.roundSeconds(round) : this.d.game.roundSeconds;
    return {
      ...(await this.playerInfoOf(player)),
      balance: { diam: diam(units), hbar: hbar(position?.tinybars ?? 0n) },
      streak: {
        startMs: score.streakStartMs == null ? null : ms(score.streakStartMs),
        multiplier: multiplierText(score.multiplier),
        nextTierAtMs:
          score.streakStartMs == null || !live
            ? null
            : (() => {
                const next = nextTierAtMs(score.streakStartMs, now, roundSeconds);
                return next == null ? null : ms(next);
              })(),
      },
      points: formatPoints(score.points),
      pointsAtMs: ms(now),
      pointsPerSecond: score.streakStartMs == null || !live ? '0' : pointsPerSecond(units, score.multiplier),
      locked: lock && position?.lock_tier ? { untilMs: ms(lock.untilMs), tier: position.lock_tier } : null,
      offers: await this.#offers(playerId, now),
    };
  }

  async build(viewerId: bigint | null): Promise<GameState> {
    const snapshot = await this.snapshot();
    return {
      serverTimeMs: ms(this.d.now()),
      chain: { network: 'testnet', configured: this.d.chain != null },
      round: this.d.rounds.info(this.d.rounds.display),
      market: this.d.market.info(this.d.chain),
      chart: this.d.market.history,
      trades: snapshot.trades,
      leaderboard: snapshot.leaderboard,
      me: viewerId == null ? null : await this.me(viewerId),
      shark: this.sources.shark?.info() ?? null,
      events: this.events(),
      rules: {
        forfeitMode: this.d.game.forfeitMode,
        minHoldDiam: diam(this.d.game.minHoldUnits),
        roundSeconds: this.d.game.roundSeconds,
      },
    };
  }

  /** The `diff` for one viewer after a change. */
  async diff(change: Change, viewerId: bigint | null): Promise<StateDiff> {
    const out: StateDiff = { serverTimeMs: ms(this.d.now()) };
    if (change.market) out.market = this.d.market.info(this.d.chain);
    if (change.chartPoint) out.chartPoint = change.chartPoint;
    if (change.trade) out.trade = change.trade;
    if (change.round) out.round = this.d.rounds.info(this.d.rounds.display);
    if (change.shark) out.shark = this.sources.shark?.info() ?? null;
    if (change.events || change.round) out.events = this.events();
    if (change.leaderboard) {
      let shared = this.#perChange.get(change);
      if (!shared) {
        shared = this.snapshot();
        this.#perChange.set(change, shared);
      }
      out.leaderboard = (await shared).leaderboard;
    }
    if (viewerId != null && (change.round || change.players?.includes(viewerId))) out.me = await this.me(viewerId);
    return out;
  }
}
