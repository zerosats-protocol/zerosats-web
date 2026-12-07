import { describe, expect, it, vi } from 'vitest';
import { NodeApiClient, type NotesScanView } from '../src/api/node-client';
import {
  createScanChecksLoader, loadScanChecks, SCAN_CHECK_LOAD_TIMEOUT_MS, type ScanChecksLoader,
} from '../src/api/node-client-validation';
import { CURSOR_STORAGE_PREFIX, readCursor } from '../src/wallet/scan-cursor';
import { scanNodeWallet } from '../src/wallet/node-wallet-scan';
import { NodeTxBackend } from '../src/wallet/tx-backend';
import { walletStorageKey } from '../src/wallet/view-key-indexes';

// The /notes/scan checks are loaded with the first scan answer, not with the page. A load that fails (offline, or an
// old file name gone after a deploy) fails that scan with SCAN_CHECK_UNAVAILABLE: the answer is never used unchecked,
// no range is recorded as scanned, and the next scan loads the checks again.
const HASH = 'ab'.repeat(32);
const TXID = 'ef'.repeat(32);
const page = (fromHeight: number, payloads: unknown[] = []) => ({ height: fromHeight, fromHeight, nextHeight: null,
  blocks: [{ height: fromHeight, hash: HASH, stateRoot: HASH, firstLeafIndex: 0, leafCount: 0, leaves: [],
    newCommitments: [], noteRoot: '9', payloads, refunds: [], nullifiers: [], mints: [], claims: [] }] });

// A node answering every scan with one block at the requested height.
function client(load: ScanChecksLoader, payloads: unknown[] = []) {
  const asked: string[] = [];
  const node = new NodeApiClient('https://node.example', { loadScanChecks: load, fetcher: async (input) => {
    const url = new URL(String(input));
    asked.push(url.pathname);
    return new Response(JSON.stringify(page(Number(url.searchParams.get('fromHeight')), payloads)), { status: 200 });
  } });
  return { node, asked };
}

const failing: ScanChecksLoader = async () => { throw new TypeError('Failed to fetch dynamically imported module'); };
// Fails `times` times, then loads the real checks.
function failingThen(times: number) {
  let calls = 0;
  const load: ScanChecksLoader = async () => {
    calls += 1;
    if (calls <= times) return failing();
    return loadScanChecks();
  };
  return { load, calls: () => calls };
}

describe('loading the scan checks on demand', () => {
  it('checks a scan answer with the loaded checks before returning it', async () => {
    const { node } = client(loadScanChecks);
    const view = await node.notesScan(5) as NotesScanView;
    expect(view.blocks.map((block) => block.height)).toEqual([5]);
    const wrong = new NodeApiClient('https://node.example', { fetcher: async () => new Response(JSON.stringify(
      { ...page(5), blocks: [{ ...page(5).blocks[0], leafCount: 1 }] }), { status: 200 }) });
    await expect(wrong.notesScan(5)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('fails the scan when the checks cannot be loaded, without returning the answer or retrying at once', async () => {
    const { node, asked } = client(failing);
    await expect(node.notesScan(5)).rejects.toMatchObject({ code: 'SCAN_CHECK_UNAVAILABLE' });
    expect(asked).toEqual(['/notes/scan']);
  });

  it('records nothing as scanned when the load fails, and scans on the next try', async () => {
    const wallet = { seedHex: '11'.repeat(32), ownerPk: '7', spendSecret: '8', viewSecretHex: '22'.repeat(32),
      viewPk: '33'.repeat(32) };
    const key = await walletStorageKey(CURSOR_STORAGE_PREFIX, 'regtest', wallet);
    const { load, calls } = failingThen(1);
    const { node } = client(load);
    await expect(scanNodeWallet({ wallet, network: 'regtest', source: node, agreeingNodes: 1, nodesDisagree: false }))
      .rejects.toMatchObject({ code: 'SCAN_CHECK_UNAVAILABLE' });
    expect(readCursor(key).nextHeight).toBe(0);
    await expect(node.notesScan(0)).resolves.toMatchObject({ blocks: [{ height: 0 }] });
    expect(calls()).toBe(2);
  });

  it('keeps the confirmation watcher polling through a failed load until the checks load', async () => {
    const { load, calls } = failingThen(2);
    const { node } = client(load, [{ txid: TXID, txIndex: 1, payloadHex: '00' }]);
    Object.assign(node, { status: async () => ({ height: 41 }) });
    const backend = new NodeTxBackend({ nodes: [node] } as never);
    expect(await backend.awaitConfirmation(TXID, { timeoutMs: 5_000, pollMs: 5 })).toBe(40);
    expect(calls()).toBe(3);
  });

  it('counts a load that never settles as failed after the timeout, and loads again next time', async () => {
    vi.useFakeTimers();
    try {
      let imports = 0;
      const load = createScanChecksLoader(() => {
        imports += 1;
        return new Promise(() => undefined);
      });
      const first = load();
      const settled = expect(first).rejects.toThrow('did not load in time');
      await vi.advanceTimersByTimeAsync(SCAN_CHECK_LOAD_TIMEOUT_MS - 1);
      expect(imports).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await settled;
      void load().catch(() => undefined);
      expect(imports).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the confirmation watcher within its deadline plus one load timeout when the load hangs', async () => {
    vi.useFakeTimers();
    try {
      const { node } = client(createScanChecksLoader(() => new Promise(() => undefined)));
      Object.assign(node, { status: async () => ({ height: 41 }) });
      const backend = new NodeTxBackend({ nodes: [node] } as never);
      const started = Date.now();
      let endedAfter = -1;
      const waiting = backend.awaitConfirmation(TXID, { timeoutMs: 5_000, pollMs: 1_000 }).catch((error: unknown) => {
        endedAfter = Date.now() - started;
        throw error;
      });
      const outcome = expect(waiting).rejects.toMatchObject({ code: 'NOT_CONFIRMED' });
      await vi.advanceTimersByTimeAsync(5_000 + SCAN_CHECK_LOAD_TIMEOUT_MS + 1_000);
      await outcome;
      expect(endedAfter).toBeGreaterThanOrEqual(5_000);
      expect(endedAfter).toBeLessThanOrEqual(5_000 + SCAN_CHECK_LOAD_TIMEOUT_MS + 1_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
