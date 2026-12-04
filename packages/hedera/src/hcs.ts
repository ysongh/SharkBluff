import { KeyList, TopicCreateTransaction, type Key } from '@hiero-ledger/sdk';

/**
 * One HCS topic per deployment (PRP §5). HOUSE is the admin; HOUSE or SHARK
 * may submit (threshold 1), so the Shark can pay for its own messages.
 */
export function buildTopicCreate(p: { adminKey: Key; submitKeys: Key[]; memo: string }): TopicCreateTransaction {
  return new TopicCreateTransaction()
    .setTopicMemo(p.memo)
    .setAdminKey(p.adminKey)
    .setSubmitKey(new KeyList(p.submitKeys, 1));
}
