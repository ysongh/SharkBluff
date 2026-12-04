import {
  AccountId,
  ScheduleCreateTransaction,
  ScheduleInfoQuery,
  Timestamp,
  TokenFreezeTransaction,
  TokenUnfreezeTransaction,
  type Client,
  type ScheduleInfo,
} from '@hiero-ledger/sdk';

/** HOUSE holds the freeze key; a frozen account can neither send nor receive DIAM (PRP §4.5). */
export const buildFreeze = (tokenId: string, accountId: string): TokenFreezeTransaction =>
  new TokenFreezeTransaction().setTokenId(tokenId).setAccountId(accountId);

export const buildUnfreeze = (tokenId: string, accountId: string): TokenUnfreezeTransaction =>
  new TokenUnfreezeTransaction().setTokenId(tokenId).setAccountId(accountId);

export interface ScheduledUnfreezeParams {
  tokenId: string;
  accountId: string;
  /** Lock end: the schedule executes at this time (long-term schedule, waitForExpiry). */
  at: Date;
  payerId: string;
  memo: string;
}

export function buildScheduledUnfreeze(p: ScheduledUnfreezeParams): ScheduleCreateTransaction {
  return new ScheduleCreateTransaction()
    .setScheduledTransaction(buildUnfreeze(p.tokenId, p.accountId))
    .setExpirationTime(Timestamp.fromDate(p.at))
    .setWaitForExpiry(true)
    .setPayerAccountId(AccountId.fromString(p.payerId))
    .setScheduleMemo(p.memo);
}

export async function scheduleInfo(client: Client, scheduleId: string): Promise<ScheduleInfo> {
  return new ScheduleInfoQuery().setScheduleId(scheduleId).execute(client);
}
