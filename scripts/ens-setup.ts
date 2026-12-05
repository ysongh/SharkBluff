// PRP §7 / §8 `pnpm ens:setup`: creates `shark.<parent>` on Sepolia with its base
// records (description, url, role, Hedera account) and the ENSIP-26 agent records
// (draft), in one resolver multicall, then reads every record back live.
// Like S5, the records go to the parent's resolver keyed by the DNS-encoded name
// (Sepolia runs ENSv2) and resolve through the Universal Resolver by wildcard.
// Needs SEPOLIA_RPC_URL, ENS_PARENT_NAME, ENS_OWNER_PRIVATE_KEY, plus SHARK_ID and
// HCS_TOPIC_ID from `pnpm run setup`. Prints PASS/FAIL/BLOCKED and the tx hash.
import { SHARK_LABEL, profileRecords, sharkAgentRecords, subname } from '@shark-bluff/core';
import {
  broadcastTx,
  ensPublicClient,
  ensWalletClient,
  etherscanTx,
  findResolver,
  normalizeName,
  readText,
  signRecordsTx,
} from '@shark-bluff/ens';
import { loadEnvLocal, missingVars } from './lib/env.ts';
import { Spike } from './spikes/harness.ts';

const shortError = (err: unknown): string => {
  const e = err as { shortMessage?: string; message?: string };
  return (e.shortMessage ?? e.message ?? String(err)).split('\n')[0]!;
};

const spike = new Spike('ENS', 'shark.<parent> with its base and agent records on Sepolia (PRP §7)');
await spike.run(async (s) => {
  loadEnvLocal();
  const missing = missingVars(['SEPOLIA_RPC_URL', 'ENS_PARENT_NAME', 'ENS_OWNER_PRIVATE_KEY', 'SHARK_ID', 'HCS_TOPIC_ID']);
  if (missing.length > 0) s.blocked(`needs ${missing.join(', ')} in .env.local (SHARK_ID and HCS_TOPIC_ID come from \`pnpm run setup\`)`);
  const ownerKey = process.env.ENS_OWNER_PRIVATE_KEY!;
  if (!/^0x[0-9a-fA-F]{64}$/.test(ownerKey)) s.blocked('ENS_OWNER_PRIVATE_KEY must be 0x-prefixed 32-byte hex');
  const rpcUrl = process.env.SEPOLIA_RPC_URL!;
  const parent = normalizeName(process.env.ENS_PARENT_NAME!);
  const name = subname(SHARK_LABEL, parent);
  const base = process.env.PUBLIC_BASE_URL?.replace(/\/$/, '') ?? null;
  const records = {
    ...profileRecords({ role: 'agent', hederaAccount: process.env.SHARK_ID!, url: base ? `${base}/shark` : null }),
    ...sharkAgentRecords({ hederaAccount: process.env.SHARK_ID!, topicId: process.env.HCS_TOPIC_ID!, url: base ? `${base}/shark` : null }),
  } as Record<string, string>;

  const publicClient = ensPublicClient(rpcUrl);
  const walletClient = ensWalletClient(rpcUrl, ownerKey as `0x${string}`);
  const resolver = await findResolver(publicClient, parent);
  s.log(`parent ${parent}: resolver ${resolver}; owner ${walletClient.account.address}`);
  s.log(`writing ${Object.keys(records).length} records for ${name}: ${Object.keys(records).join(', ')}`);

  let signed;
  try {
    signed = await signRecordsTx({ publicClient, walletClient, resolver, name, records });
  } catch (err) {
    s.check('the owner can write records for names under the parent (simulation)', false, shortError(err));
    return 'simulation reverted (likely no ROLE_SET_TEXT on the parent resolver): owner decision on the ENSv2 subname model';
  }
  s.log(`signed; tx hash ${signed.hash} (nonce ${signed.nonce})`);
  await broadcastTx(publicClient, signed.serialized);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: signed.hash });
  s.external(`setText multicall for ${name}`, signed.hash, receipt.status, etherscanTx(signed.hash));
  s.check('records transaction mined', receipt.status === 'success', `block ${receipt.blockNumber}`);
  for (const [key, value] of Object.entries(records)) {
    const got = await readText(publicClient, name, key);
    s.check(`read back ${key} for ${name}`, got === value, got === value ? '' : `got ${JSON.stringify(got)}`);
  }
  s.link('ENS app', `https://sepolia.app.ens.domains/${name}`);
  return `${name} resolves with live records`;
});
