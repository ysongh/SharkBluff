// PRP §5 / §11 Phase 0: create HOUSE, POT, SHARK and DESK, the DIAM token and the
// HCS topic from OPERATOR, and write their IDs/keys to .env.local (gitignored, 0600).
// DESK, the sell desk, receives sells: Hedera exempts the treasury (HOUSE) from
// custom fees even as a receiver (VERIFY S1), so only a sell to DESK pays the tax.
// - Idempotent: anything already in .env.local is kept, never recreated.
// - Write-ahead: a new account's key is saved BEFORE the account is created, so a
//   crash can never leave a funded account without its key (recovered via mirror).
// - Prints IDs, tx IDs and Hashscan links; never prints a key or secret.
import { randomBytes } from 'node:crypto';
import { hbarToTinybars } from '@shark-bluff/core';
import {
  buildDiamTokenCreate,
  buildTopicCreate,
  createAccount,
  createClient,
  describeFees,
  exitTaxFees,
  generateEd25519Key,
  hashscan,
  mirrorAccountsByPublicKey,
  parsePrivateKey,
  submit,
  tokenInfo,
  type Signer,
  type TxResult,
} from '@shark-bluff/hedera';
import { updateEnvLocal } from './lib/env.ts';
import { loadHederaEnv } from './lib/hedera-env.ts';

type Role = 'HOUSE' | 'POT' | 'SHARK' | 'DESK';

// Initial HBAR per system account (env-overridable). HOUSE pays fees for player
// trades, locks and unlocks; POT pays payout fees; SHARK pays its own fees.
// SHARK_START_HBAR (the Shark's trading inventory) is funded at round start (PRP §6).
const ROLES: Record<Role, { hbarVar: string; defaultHbar: string; memo: string }> = {
  HOUSE: { hbarVar: 'SETUP_HOUSE_HBAR', defaultHbar: '100', memo: 'sharkbluff HOUSE (treasury, market maker)' },
  POT: { hbarVar: 'SETUP_POT_HBAR', defaultHbar: '20', memo: 'sharkbluff POT (fee collector, payouts)' },
  SHARK: { hbarVar: 'SETUP_SHARK_HBAR', defaultHbar: '20', memo: 'sharkbluff SHARK (agent)' },
  // DESK only receives DIAM (no fees to pay); its DIAM counts as the house's inventory.
  DESK: { hbarVar: 'SETUP_DESK_HBAR', defaultHbar: '1', memo: 'sharkbluff DESK (sell desk: sells land here so the exit tax applies)' },
};

const loaded = loadHederaEnv({ systemAccounts: false });
if (!loaded.ok) {
  console.log(`BLOCKED: ${loaded.problem}`);
  process.exit(2);
}
const { env } = loaded;
const op = createClient('testnet', env.operator);
const txs: Array<{ label: string; txId: string; status: string }> = [];

function record(label: string, result: TxResult): void {
  txs.push({ label, txId: result.txId, status: result.status });
  console.log(`  TX  ${label}: ${result.txId} [${result.status}] ${hashscan.transaction('testnet', result.txId)}`);
  if (!result.ok) throw new Error(`${label} failed with ${result.status}`);
}

async function ensureAccount(role: Role): Promise<Signer> {
  const idVar = `${role}_ID`;
  const keyVar = `${role}_KEY`;
  const existingId = process.env[idVar];
  if (existingId) {
    console.log(`${role}: ${existingId} (exists, kept)`);
    return { accountId: existingId, privateKey: parsePrivateKey(process.env[keyVar] ?? '') };
  }
  let key;
  if (process.env[keyVar]) {
    key = parsePrivateKey(process.env[keyVar]!);
    const found = await mirrorAccountsByPublicKey(env.mirrorUrl, key.publicKey.toStringRaw());
    if (found[0]) {
      updateEnvLocal({ [idVar]: found[0] });
      console.log(`${role}: ${found[0]} (recovered from the mirror node by public key)`);
      return { accountId: found[0], privateKey: key };
    }
  } else {
    key = generateEd25519Key();
    updateEnvLocal({ [keyVar]: key.toStringDer() }); // write-ahead, before the account exists
  }
  const cfg = ROLES[role];
  const hbar = process.env[cfg.hbarVar] ?? cfg.defaultHbar;
  const result = await createAccount(op, {
    publicKey: key.publicKey,
    initialTinybars: hbarToTinybars(hbar),
    maxAutoAssociations: -1, // system accounts: unlimited, so spike/fee-collector tokens never run out of slots
    memo: cfg.memo,
  });
  record(`create ${role} (${hbar} HBAR)`, result);
  updateEnvLocal({ [idVar]: result.accountId! });
  console.log(`${role}: ${result.accountId} (created) ${hashscan.account('testnet', result.accountId!)}`);
  return { accountId: result.accountId!, privateKey: key };
}

let exitCode = 0;
try {
  const generated: Record<string, string> = {};
  // Generated once. Changing ENCRYPTION_KEY later makes stored custodial keys unreadable.
  if (!process.env.ENCRYPTION_KEY) generated.ENCRYPTION_KEY = randomBytes(32).toString('hex');
  if (!process.env.ADMIN_TOKEN) generated.ADMIN_TOKEN = randomBytes(32).toString('hex');
  if (Object.keys(generated).length > 0) {
    updateEnvLocal(generated);
    console.log(`generated ${Object.keys(generated).join(', ')} (written to .env.local, not printed)`);
  }

  const house = await ensureAccount('HOUSE');
  const pot = await ensureAccount('POT');
  const shark = await ensureAccount('SHARK');
  await ensureAccount('DESK');

  if (process.env.TOKEN_ID) {
    const info = await tokenInfo(op, process.env.TOKEN_ID);
    console.log(`TOKEN: ${process.env.TOKEN_ID} ${info.symbol} (exists, kept); fees: ${describeFees(info.customFees).join('; ')}`);
  } else {
    const result = await submit(
      op,
      buildDiamTokenCreate({
        treasuryId: house.accountId,
        houseKey: house.privateKey.publicKey,
        customFees: exitTaxFees({ collectorId: pot.accountId, numerator: env.tax.num, denominator: env.tax.den }),
        memo: 'Shark Bluff DIAM (Hedera testnet game token, no value)',
      }),
      { signers: [house.privateKey, pot.privateKey] },
    );
    record('create DIAM token', result);
    const tokenId = result.receipt!.tokenId!.toString();
    updateEnvLocal({ TOKEN_ID: tokenId });
    console.log(`TOKEN: ${tokenId} (created) ${hashscan.token('testnet', tokenId)}`);
  }

  if (process.env.HCS_TOPIC_ID) {
    console.log(`TOPIC: ${process.env.HCS_TOPIC_ID} (exists, kept)`);
  } else {
    const result = await submit(
      op,
      buildTopicCreate({
        adminKey: house.privateKey.publicKey,
        submitKeys: [house.privateKey.publicKey, shark.privateKey.publicKey],
        memo: 'Shark Bluff game log (Hedera testnet)',
      }),
      { signers: [house.privateKey] },
    );
    record('create HCS topic', result);
    const topicId = result.receipt!.topicId!.toString();
    updateEnvLocal({ HCS_TOPIC_ID: topicId });
    console.log(`TOPIC: ${topicId} (created) ${hashscan.topic('testnet', topicId)}`);
  }
  console.log('PASS: setup complete; .env.local updated (secrets not printed)');
} catch (err) {
  console.log(`FAIL: ${(err as Error).message}`);
  exitCode = 1;
} finally {
  op.close();
  console.log(`transaction IDs (${txs.length}):`);
  for (const t of txs) console.log(`  ${t.txId}  ${t.status}  ${t.label}`);
}
process.exit(exitCode);
