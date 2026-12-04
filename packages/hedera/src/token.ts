import {
  CustomFixedFee,
  CustomFractionalFee,
  FeeAssessmentMethod,
  TokenCreateTransaction,
  TokenFeeScheduleUpdateTransaction,
  TokenInfoQuery,
  TokenSupplyType,
  type Client,
  type CustomFee,
  type PublicKey,
  type TokenInfo,
} from '@hiero-ledger/sdk';

/** PRP §4.1: Diamond / DIAM, 2 decimals, finite supply 10,000,000.00, all minted to HOUSE. */
export const DIAM = {
  name: 'Diamond',
  symbol: 'DIAM',
  decimals: 2,
  supplyUnits: 1_000_000_000n,
} as const;

export interface ExitTaxConfig {
  /** Collector of the 20% fractional fee: POT (PRP §4.2), or HOUSE under fallback 2. */
  collectorId: string;
  numerator: number;
  denominator: number;
  /** Fallback 1: every collector of this token's fees is exempt from all of them. */
  allCollectorsAreExempt?: boolean;
  /** Fallback 1: a second, negligible fixed fee in DIAM units, collected by HOUSE. */
  extraFixedFee?: { collectorId: string; units: bigint; tokenId?: string };
}

export function exitTaxFees(cfg: ExitTaxConfig): CustomFee[] {
  const exempt = cfg.allCollectorsAreExempt ?? false;
  const fees: CustomFee[] = [
    new CustomFractionalFee()
      .setNumerator(cfg.numerator)
      .setDenominator(cfg.denominator)
      // Inclusive == netOfTransfers false: the fee comes out of the amount transferred.
      .setAssessmentMethod(FeeAssessmentMethod.Inclusive)
      .setFeeCollectorAccountId(cfg.collectorId)
      .setAllCollectorsAreExempt(exempt),
  ];
  if (cfg.extraFixedFee) {
    const fixed = new CustomFixedFee()
      .setAmount(cfg.extraFixedFee.units)
      .setFeeCollectorAccountId(cfg.extraFixedFee.collectorId)
      .setAllCollectorsAreExempt(exempt);
    if (cfg.extraFixedFee.tokenId) fixed.setDenominatingTokenId(cfg.extraFixedFee.tokenId);
    else fixed.setDenominatingTokenToSameToken();
    fees.push(fixed);
  }
  return fees;
}

export interface DiamTokenParams {
  treasuryId: string;
  /** HOUSE holds the admin, freeze and fee-schedule keys (PRP §5). */
  houseKey: PublicKey;
  customFees: CustomFee[];
  memo: string;
  /** Spike tokens use a distinct name/symbol so they are easy to tell apart on Hashscan. */
  name?: string;
  symbol?: string;
}

export function buildDiamTokenCreate(p: DiamTokenParams): TokenCreateTransaction {
  return new TokenCreateTransaction()
    .setTokenName(p.name ?? DIAM.name)
    .setTokenSymbol(p.symbol ?? DIAM.symbol)
    .setDecimals(DIAM.decimals)
    .setInitialSupply(DIAM.supplyUnits)
    .setSupplyType(TokenSupplyType.Finite)
    .setMaxSupply(DIAM.supplyUnits)
    .setTreasuryAccountId(p.treasuryId)
    .setAdminKey(p.houseKey)
    .setFreezeKey(p.houseKey)
    .setFeeScheduleKey(p.houseKey)
    .setFreezeDefault(false)
    .setCustomFees(p.customFees)
    .setTokenMemo(p.memo);
}

export function buildFeeScheduleUpdate(
  tokenId: string,
  fees: CustomFee[],
): TokenFeeScheduleUpdateTransaction {
  return new TokenFeeScheduleUpdateTransaction().setTokenId(tokenId).setCustomFees(fees);
}

export async function tokenInfo(client: Client, tokenId: string): Promise<TokenInfo> {
  return new TokenInfoQuery().setTokenId(tokenId).execute(client);
}

/** Human-readable fee schedule for reports. */
export function describeFees(fees: CustomFee[]): string[] {
  return fees.map((fee) => {
    const exempt = `allCollectorsAreExempt=${fee.allCollectorsAreExempt}`;
    if (fee instanceof CustomFractionalFee) {
      const method = fee.assessmentMethod?.toString() ?? 'INCLUSIVE(default)';
      return `fractional ${fee.numerator}/${fee.denominator} -> ${fee.feeCollectorAccountId} (${method}, ${exempt})`;
    }
    if (fee instanceof CustomFixedFee) {
      return `fixed ${fee.amount} units -> ${fee.feeCollectorAccountId} (${exempt})`;
    }
    return `other fee -> ${fee.feeCollectorAccountId} (${exempt})`;
  });
}
