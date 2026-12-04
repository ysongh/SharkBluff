import { spotPriceTinybars, type ChartPoint, type MarketInfo } from '@shark-bluff/core';
import { DIAM, hashscan } from '@shark-bluff/hedera';
import type { ChainGateway } from '../chain/gateway.ts';
import type { GameConfig } from '../config.ts';
import { recentTrades } from '../db/repos/ledger.ts';
import type { Db } from '../db/tx.ts';
import { diam, hbar, ms } from '../lib/util.ts';

const CHART_POINTS = 300;

/**
 * The server's view of the market: HOUSE and POT DIAM balances, loaded from
 * the mirror at boot and then moved by the server's own receipts (the source
 * of truth). Circulating supply = TOTAL − HOUSE (POT's tokens circulate).
 */
export class Market {
  houseUnits: bigint = DIAM.supplyUnits;
  potUnits = 0n;
  history: ChartPoint[] = [];

  constructor(private readonly game: GameConfig) {}

  get circulatingUnits(): bigint {
    return DIAM.supplyUnits - this.houseUnits;
  }

  get priceTinybars(): bigint {
    return spotPriceTinybars(this.game.curve, this.circulatingUnits);
  }

  async load(db: Db, chain: ChainGateway | null, nowMs: number): Promise<void> {
    if (chain) {
      const balances = await chain.balances();
      if (balances.houseUnits != null) this.houseUnits = balances.houseUnits;
      if (balances.potUnits != null) this.potUnits = balances.potUnits;
    }
    const trades = await recentTrades(db, CHART_POINTS);
    this.history = trades
      .reverse()
      .filter((t) => t.price_after != null)
      .map((t) => ({ atMs: t.ts_ms.toString(), priceHbar: hbar(BigInt(t.price_after!)) }));
    if (this.history.length === 0) this.pushPrice(nowMs);
  }

  applyBuy(units: bigint): void {
    this.houseUnits -= units;
  }

  applySell(houseReceivedUnits: bigint, potReceivedUnits: bigint): void {
    this.houseUnits += houseReceivedUnits;
    this.potUnits += potReceivedUnits;
  }

  pushPrice(atMs: number): ChartPoint {
    const point = { atMs: ms(atMs), priceHbar: hbar(this.priceTinybars) };
    this.history.push(point);
    if (this.history.length > CHART_POINTS) this.history.splice(0, this.history.length - CHART_POINTS);
    return point;
  }

  info(chain: ChainGateway | null): MarketInfo {
    return {
      tokenId: chain?.tokenId ?? null,
      tokenUrl: chain ? hashscan.token('testnet', chain.tokenId) : null,
      priceHbar: hbar(this.priceTinybars),
      circulatingDiam: diam(this.circulatingUnits),
      potDiam: diam(this.potUnits),
      tax: { num: Number(this.game.tax.num), den: Number(this.game.tax.den) },
    };
  }
}
