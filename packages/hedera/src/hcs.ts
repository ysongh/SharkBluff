import { KeyList, TopicCreateTransaction, TopicMessageSubmitTransaction, type Key } from '@hiero-ledger/sdk';

/** HCS messages above this size are chunked by the SDK; Shark Bluff keeps every message within one chunk. */
export const HCS_MAX_MESSAGE_BYTES = 1024;

/**
 * One JSON message to the deployment topic (PRP §5). The payer must hold a
 * submit key (HOUSE or SHARK). Refuses messages that would need chunking.
 */
export function buildTopicMessage(topicId: string, message: string): TopicMessageSubmitTransaction {
  const bytes = new TextEncoder().encode(message);
  if (bytes.length > HCS_MAX_MESSAGE_BYTES) {
    throw new RangeError(`HCS message is ${bytes.length} bytes; the limit here is ${HCS_MAX_MESSAGE_BYTES}`);
  }
  return new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(bytes).setMaxChunks(1);
}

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
