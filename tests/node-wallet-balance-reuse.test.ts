import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Signet 2026-11-29: a scan of a slow node took longer than the reuse window, and each 15 s snapshot refresh began
// another full scan beside it. A read while a scan runs, or within the window after it ended, shares that scan.
const mocks = vi.hoisted(() => ({
  scans: [] as Array<{ resolve: (value: unknown) => void; reject: (error: unknown) => void }>,
  scanNodeWallet: vi.fn(),
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ seed: 'ab'.repeat(32), ownerPk: '4242', spendSecret: '7', viewSecret: 'cd',
    viewPk: '9', address: 'tzsat1test' }),
}));
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: [{ url: 'https://one.test', client: {}, height: 1 }],
    fastestFirst: [{ url: 'https://one.test', client: {}, height: 1 }], writesPaused: false, answeredCount: 1 }),
}));
vi.mock('../src/wallet/node-wallet-scan', () => ({ scanNodeWallet: mocks.scanNodeWallet }));
vi.mock('../src/wallet/agreed-note-root', () => ({ checkScanRoot: async () => 'confirmed' }));

const { forgetNodeWalletScan, readNodeWalletBalance } = await import('../src/api/node-wallet-balance');
const { emptyScanCursor } = await import('../src/wallet/scan-cursor');

const settle = () => vi.advanceTimersByTimeAsync(0);
// The scan starts after the cursor key is hashed (crypto.subtle), which fake timers do not drive.
const scansStarted = (count: number) => vi.waitFor(() => expect(mocks.scanNodeWallet).toHaveBeenCalledTimes(count));

describe('the wallet scan behind the balance', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.scans.length = 0;
    mocks.scanNodeWallet.mockReset();
    // A scan resolves with the balance it is given, and a cursor nothing reads here.
    mocks.scanNodeWallet.mockImplementation(() => new Promise((resolve, reject) => {
      mocks.scans.push({ resolve: (balance) => resolve({ balance, cursor: emptyScanCursor(), keep: async () => {} }),
        reject });
    }));
  });
  afterEach(async () => {
    for (const scan of mocks.scans) scan.resolve({ availableAtomic: 0n });
    await settle();
    forgetNodeWalletScan();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
  });

  it('is shared by the snapshot refreshes while a scan runs longer than 15 s', async () => {
    const first = readNodeWalletBalance();
    await scansStarted(1);
    await vi.advanceTimersByTimeAsync(15_000);
    const refreshed = readNodeWalletBalance();
    await vi.advanceTimersByTimeAsync(15_000);
    const refreshedAgain = readNodeWalletBalance();
    expect(refreshed).toBe(first);
    expect(refreshedAgain).toBe(first);
    mocks.scans[0].resolve({ availableAtomic: 5n });
    await expect(refreshedAgain).resolves.toMatchObject({ availableAtomic: 5n });
    expect(mocks.scanNodeWallet).toHaveBeenCalledTimes(1);
  });

  it('is reused for the window counted from its end, then scanned again', async () => {
    const first = readNodeWalletBalance();
    await scansStarted(1);
    await vi.advanceTimersByTimeAsync(20_000);
    mocks.scans[0].resolve({ availableAtomic: 1n });
    await first;
    await vi.advanceTimersByTimeAsync(9_000);
    expect(readNodeWalletBalance()).toBe(first);
    await vi.advanceTimersByTimeAsync(2_000);
    readNodeWalletBalance();
    await scansStarted(2);
  });

  it('scans again after a confirmed transaction, once the running scan has ended', async () => {
    readNodeWalletBalance();
    await scansStarted(1);
    forgetNodeWalletScan();
    const next = readNodeWalletBalance();
    await settle();
    expect(mocks.scanNodeWallet).toHaveBeenCalledTimes(1);
    mocks.scans[0].resolve({ availableAtomic: 1n });
    await scansStarted(2);
    mocks.scans[1].resolve({ availableAtomic: 2n });
    await expect(next).resolves.toMatchObject({ availableAtomic: 2n });
  });

  it('starts afresh after a failed scan', async () => {
    const failed = readNodeWalletBalance();
    await scansStarted(1);
    mocks.scans[0].reject(new Error('node down'));
    await expect(failed).rejects.toThrow('node down');
    readNodeWalletBalance();
    await scansStarted(2);
  });
});
