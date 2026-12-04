import { closeClients, hashscan, type Client, type TxResult } from '@shark-bluff/hedera';

export type Verdict = 'PASS' | 'FAIL' | 'BLOCKED';

export class BlockedError extends Error {}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Spike runner (AGENTS.md: print PASS/FAIL and every tx ID created).
 * - check(): a counted assertion; any failed check makes the spike FAIL.
 * - observe(): prints an uncounted observation (used before choosing a fallback).
 * - blocked(): missing credentials/prerequisites -> BLOCKED (exit code 2).
 * Exit codes: 0 PASS, 1 FAIL, 2 BLOCKED.
 */
export class Spike {
  private readonly txs: Array<{ label: string; txId: string; status: string }> = [];
  private readonly clients: Client[] = [];
  private checks = 0;
  private failures = 0;

  constructor(
    readonly id: string,
    readonly title: string,
  ) {}

  log(message: string): void {
    console.log(`  ${message}`);
  }

  link(label: string, url: string): void {
    console.log(`  LINK  ${label}: ${url}`);
  }

  /** Records a transaction, failed or not: failures are evidence too. */
  tx(label: string, result: Pick<TxResult, 'txId' | 'status' | 'stage'>): void {
    this.txs.push({ label, txId: result.txId, status: result.status });
    const stage = result.stage === 'precheck' ? ', rejected at precheck' : '';
    console.log(`  TX    ${label}: ${result.txId} [${result.status}${stage}]`);
    console.log(`        ${hashscan.transaction('testnet', result.txId)}`);
  }

  /** Records a transaction on another chain (ENS on Sepolia). */
  external(label: string, id: string, status: string, url: string): void {
    this.txs.push({ label, txId: id, status });
    console.log(`  TX    ${label}: ${id} [${status}]`);
    console.log(`        ${url}`);
  }

  /** Records the transaction and stops the spike if it did not succeed. */
  require<T extends TxResult>(label: string, result: T): T {
    this.tx(label, result);
    if (!result.ok) throw new Error(`${label} failed with ${result.status}`);
    return result;
  }

  check(label: string, ok: boolean, detail = ''): boolean {
    this.checks += 1;
    if (!ok) this.failures += 1;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` (${detail})` : ''}`);
    return ok;
  }

  observe(label: string, ok: boolean, detail = ''): boolean {
    console.log(`  ${ok ? 'yes ' : 'no  '}  ${label}${detail ? ` (${detail})` : ''}`);
    return ok;
  }

  blocked(reason: string): never {
    throw new BlockedError(reason);
  }

  track(client: Client): Client {
    this.clients.push(client);
    return client;
  }

  async run(body: (spike: Spike) => Promise<string | void>): Promise<never> {
    console.log(`=== ${this.id}: ${this.title}`);
    let verdict: Verdict;
    let note = '';
    try {
      note = (await body(this)) ?? '';
      verdict = this.failures === 0 && this.checks > 0 ? 'PASS' : 'FAIL';
    } catch (err) {
      if (err instanceof BlockedError) {
        verdict = 'BLOCKED';
        note = err.message;
      } else {
        verdict = 'FAIL';
        note = `stopped: ${(err as Error).message}`;
      }
    } finally {
      closeClients(...this.clients);
    }
    console.log(`--- ${this.id} transaction IDs (${this.txs.length}):`);
    for (const t of this.txs) console.log(`  ${t.txId}  ${t.status}  ${t.label}`);
    console.log(`=== ${this.id} RESULT: ${verdict}${note ? ` (${note})` : ''}`);
    process.exit(verdict === 'PASS' ? 0 : verdict === 'BLOCKED' ? 2 : 1);
  }
}
