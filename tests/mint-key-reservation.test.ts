import { beforeEach, describe, expect, it, vi } from 'vitest';

// The index of a MINT given to signing is kept across a page reload and other tabs.
class FakeStorage {
  values = new Map<string, string>();
  blocked = false;
  getItem(key: string) { if (this.blocked) throw new Error('blocked'); return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (this.blocked) throw new Error('blocked'); this.values.set(key, value); }
}
const storage = new FakeStorage();
const wallet = { network: 'signet' as const, ownerPk: '123' };
const GAP = 20;
const DAY_MS = 24 * 60 * 60 * 1_000;

// A page: its own copy of the module, sharing only the storage, as a reload or another tab does.
async function openPage() {
  vi.resetModules();
  const { withMintKeyIndex } = await import('../src/wallet/mint-key-reservation');
  return (scanIndex = 0, owner = wallet) =>
    withMintKeyIndex(owner, scanIndex, GAP, async (index) => index);
}

beforeEach(() => {
  storage.values.clear();
  storage.blocked = false;
  vi.stubGlobal('localStorage', storage);
  vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
  return () => { vi.useRealTimers(); vi.unstubAllGlobals(); };
});

describe('the MINT key index of a page', () => {
  it('moves on after a signed MINT, also after a reload and in another tab', async () => {
    const page = await openPage();
    expect((await page()).draft).toBe(0);
    expect((await page()).draft).toBe(1);
    const reloaded = await openPage();
    expect((await reloaded()).draft).toBe(2);
    expect((await page()).draft).toBe(3);
  });

  it('starts at the scan\'s index once that is higher', async () => {
    const page = await openPage();
    await page();
    expect((await page(7)).draft).toBe(7);
  });

  it('keeps nothing for a MINT that stopped before signing', async () => {
    vi.resetModules();
    const { withMintKeyIndex } = await import('../src/wallet/mint-key-reservation');
    await expect(withMintKeyIndex(wallet, 0, GAP, async () => { throw new Error('terms changed'); }))
      .rejects.toThrow('terms changed');
    expect((await withMintKeyIndex(wallet, 0, GAP, async (index) => index)).draft).toBe(0);
  });

  it('gives a refused signature\'s index to the next page but not to this one', async () => {
    const page = await openPage();
    (await page()).releaseUnsigned();
    expect((await page()).draft).toBe(1);
    const reloaded = await openPage();
    expect((await reloaded()).draft).toBe(0);
  });

  it('keeps the indexes of two wallets apart across a reload', async () => {
    await (await openPage())();
    const other = { network: 'signet' as const, ownerPk: '456' };
    expect((await (await openPage())(0, other)).draft).toBe(0);
  });

  it('stops instead of leaving the range a scan from the seed finds again, until two weeks have passed', async () => {
    for (let index = 0; index < GAP; index += 1) expect((await (await openPage())()).draft).toBe(index);
    await expect((await openPage())()).rejects.toMatchObject({ code: 'MINT_KEY_INDEX_USED' });
    vi.setSystemTime(Date.now() + 14 * DAY_MS);
    expect((await (await openPage())()).draft).toBe(0);
  });

  it('still moves on within the page when storage is blocked', async () => {
    storage.blocked = true;
    const page = await openPage();
    expect((await page()).draft).toBe(0);
    expect((await page()).draft).toBe(1);
  });

  it('ignores stored data it did not write', async () => {
    const page = await openPage();
    await page();
    const [key] = [...storage.values.keys()];
    for (const bad of ['{', '{"a":1}', '[null,{"index":-1,"until":9e15},{"index":0,"until":9e15},{"index":0}]']) {
      storage.values.set(key, bad);
      expect((await (await openPage())()).draft, bad).toBe(0);
    }
  });

  it('stores no identity, only numbers under a hash', async () => {
    await (await openPage())();
    const [[key, value]] = [...storage.values.entries()];
    expect(key).toMatch(/^zsat:mint-key-indexes:signet:[0-9a-f]{64}$/);
    expect(JSON.parse(value)).toEqual([{ index: 0, until: Date.now() + 14 * DAY_MS }]);
  });

  it('builds in one tab at a time when the browser has Web Locks', async () => {
    let tail: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, run: () => Promise<unknown>) => {
      const result = tail.then(run);
      tail = result.catch(() => undefined);
      return result;
    });
    vi.stubGlobal('navigator', { locks: { request } });
    const [first, second] = [await openPage(), await openPage()];
    const drafts = await Promise.all([first(), second()]);
    // Either page may ask for the lock first.
    expect(drafts.map(({ draft }) => draft).sort()).toEqual([0, 1]);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
