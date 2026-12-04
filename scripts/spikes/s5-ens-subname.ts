// S5 (PRP §7 VERIFY): one ENS subname + text record written and read back on Sepolia.
// Finding recorded in Phase 0: Sepolia now runs ENSv2 (docs.ens.domains/learn/deployments,
// 'Sepolia (ENSv2)'); the ENSv1 contracts there are 'no longer in use'. So this spike
// uses the ENSv2 path: records for <label>.<parent> written to the parent's resolver
// (setText(bytes dnsName, key, value) via multicall), resolved by wildcard through the
// Universal Resolver. Part A needs no credentials; Part B needs the owner's parent name.
import { randomBytes } from 'node:crypto';
import {
  ENS_CHAIN,
  ensPublicClient,
  ensWalletClient,
  etherscanTx,
  findResolver,
  normalizeName,
  readAddress,
  readText,
  setTextRecords,
} from '@shark-bluff/ens';
import { loadEnvLocal, missingVars } from '../lib/env.ts';
import { Spike } from './harness.ts';

// Published by ENS (docs.ens.domains/web/ensv2-readiness) to check ENSv2-ready resolution.
const READINESS_NAME = 'ur.integration-tests.eth';
const READINESS_ADDRESS = '0x2222222222222222222222222222222222222222';

const shortError = (err: unknown): string => {
  const e = err as { shortMessage?: string; message?: string };
  return (e.shortMessage ?? e.message ?? String(err)).split('\n')[0]!;
};

const spike = new Spike('S5', 'ENS subname + text record on Sepolia (PRP §7)');
await spike.run(async (s) => {
  loadEnvLocal();
  const rpcUrl = process.env.SEPOLIA_RPC_URL || undefined;
  const publicClient = ensPublicClient(rpcUrl);
  s.log(`Sepolia via ${rpcUrl ? 'SEPOLIA_RPC_URL' : "viem's default public RPC"}; Universal Resolver ${ENS_CHAIN.contracts.ensUniversalResolver.address}`);

  // Part A: live read through the Sepolia Universal Resolver.
  const block = await publicClient.getBlockNumber();
  const resolved = await readAddress(publicClient, READINESS_NAME);
  s.check(
    `live read: ${READINESS_NAME} resolves through the Sepolia Universal Resolver`,
    resolved?.toLowerCase() === READINESS_ADDRESS,
    `got ${resolved ?? 'null'} at block ${block}`,
  );

  // Part B: write path. Needs the owner's parent name, key and an RPC URL.
  const missing = missingVars(['SEPOLIA_RPC_URL', 'ENS_PARENT_NAME', 'ENS_OWNER_PRIVATE_KEY']);
  if (missing.length > 0) s.blocked(`write path needs ${missing.join(', ')} in .env.local (read path checked above)`);
  const ownerKey = process.env.ENS_OWNER_PRIVATE_KEY!;
  if (!/^0x[0-9a-fA-F]{64}$/.test(ownerKey)) s.blocked('ENS_OWNER_PRIVATE_KEY must be 0x-prefixed 32-byte hex');
  const parent = normalizeName(process.env.ENS_PARENT_NAME!);
  const walletClient = ensWalletClient(rpcUrl!, ownerKey as `0x${string}`);
  const name = `s5-${randomBytes(3).toString('hex')}.${parent}`;
  const resolver = await findResolver(publicClient, parent);
  s.log(`parent ${parent}: resolver ${resolver}; owner ${walletClient.account.address}; subname ${name}`);

  const records = { description: 'Shark Bluff S5 spike (testnet)', 'com.sharkbluff.role': 'player' };
  let hash: `0x${string}`;
  try {
    hash = await setTextRecords({ publicClient, walletClient, resolver, name, records });
  } catch (err) {
    s.check('the owner can write subname records on the parent resolver', false, shortError(err));
    return 'write reverted (likely no ROLE_SET_TEXT on the parent resolver): owner decision on ENSv2 subname model';
  }
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  s.external('setText multicall for the subname', hash, receipt.status, etherscanTx(hash));
  s.check('records transaction mined', receipt.status === 'success', `block ${receipt.blockNumber}`);
  for (const [key, value] of Object.entries(records)) {
    const got = await readText(publicClient, name, key);
    s.check(`read back ${key} for ${name}`, got === value, `got ${JSON.stringify(got)}`);
  }
  return `ENSv2 subname records for ${name}`;
});
