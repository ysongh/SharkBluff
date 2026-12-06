import { NO_TAX, spotPriceTinybars, type ChartPoint, type MarketInfo, type PricePoint, type Tax } from '@shark-bluff/core';
import { DIAM, hashscan } from '@shark-bluff/hedera';
import type { ChainGateway } from '../chain/gateway.ts';
import type { GameConfig } from '../config.ts';
import { priceHistory } from '../db/repos/ledger.ts';
import type { Db } from '../db/tx.ts';
import { diam, hbar, ms } from '../lib/util.ts';

const CHART_POINTS = 300;

/**
 * The server's view of the market: the house's and POT's DIAM balances, loaded
 * from the mirror at boot and then moved by the server's own receipts (the
 * source of truth). Circulating supply = TOTAL − house inventory (POT's tokens
 * circulate).
 */
export class Market {
  /** The house's inventory: HOUSE (the treasury, which buys come from) plus the sell desk (which sells go to). */
  houseUnits: bigint = DIAM.supplyUnits;
  potUnits = 0n;
  history: ChartPoint[] = [];
  /** The same prices as bigint tinybars, for crash detection (PRP §4.7) and bots. */
  points: PricePoint[] = [];
  /** PRP §4.9: true while the token's custom fee is cleared on Hedera (the cash-out window). */
  taxWaived = false;

  constructor(private readonly game: GameConfig) {}

  get circulatingUnits(): bigint {
    return DIAM.supplyUnits - this.houseUnits;
  }

  get priceTinybars(): bigint {
    return spotPriceTinybars(this.game.curve, this.circulatingUnits);
  }

  /** The exit tax the network applies right now: none during the cash-out window. */
  get tax(): Tax {
    return this.taxWaived ? NO_TAX : this.game.tax;
  }

  async load(db: Db, chain: ChainGateway | null, nowMs: number): Promise<{ sharkUnits: bigint | null }> {
    let sharkUnits: bigint | null = null;
    if (chain) {
      const balances = await chain.balances();
      if (balances.houseUnits != null) this.houseUnits = balances.houseUnits;
      if (balances.potUnits != null) this.potUnits = balances.potUnits;
      sharkUnits = balances.sharkUnits;
    }
    const prices = await priceHistory(db, CHART_POINTS);
    this.points = prices.map((p) => ({ atMs: Number(p.ts_ms), price: BigInt(p.price) }));
    this.history = this.points.map((p) => ({ atMs: ms(p.atMs), priceHbar: hbar(p.price) }));
    if (this.history.length === 0) this.pushPrice(nowMs);
    return { sharkUnits };
  }

  applyBuy(units: bigint): void {
    this.houseUnits -= units;
  }

  applySell(houseReceivedUnits: bigint, potReceivedUnits: bigint): void {
    this.houseUnits += houseReceivedUnits;
    this.potUnits += potReceivedUnits;
  }

  pushPrice(atMs: number): ChartPoint {
    const price = this.priceTinybars;
    const point = { atMs: ms(atMs), priceHbar: hbar(price) };
    this.history.push(point);
    this.points.push({ atMs, price });
    if (this.history.length > CHART_POINTS) this.history.splice(0, this.history.length - CHART_POINTS);
    if (this.points.length > CHART_POINTS) this.points.splice(0, this.points.length - CHART_POINTS);
    return point;
  }

  /** Spot prices since a time (oldest first). */
  pricesSince(sinceMs: number): PricePoint[] {
    return this.points.filter((p) => p.atMs >= sinceMs);
  }

  info(chain: ChainGateway | null): MarketInfo {
    return {
      tokenId: chain?.tokenId ?? null,
      tokenUrl: chain ? hashscan.token('testnet', chain.tokenId) : null,
      priceHbar: hbar(this.priceTinybars),
      circulatingDiam: diam(this.circulatingUnits),
      potDiam: diam(this.potUnits),
      tax: { num: Number(this.game.tax.num), den: Number(this.game.tax.den) },
      taxWaived: this.taxWaived,
    };
  }
}
