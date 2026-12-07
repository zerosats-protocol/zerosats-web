import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditCursorNote } from './fixtures/audit-web-wallet';

function storageFixture() {
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
  vi.stubGlobal('localStorage', storage);
  return storage;
}

afterEach(() => vi.unstubAllGlobals());

describe('scan cursor privacy', () => {
  it('keeps the complete cursor in memory without persisting any wallet records', async () => {
    const storage = storageFixture();
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    const cursor = { ...cursorModule.emptyScanCursor(), nextHeight: 3, notes: [auditCursorNote] };
    cursorModule.writeCursor('zsat:scan-cursor:regtest:privacy', cursor);
    expect(storage.length).toBe(0);
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:privacy')).toEqual(cursor);
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:privacy')).not.toBe(cursor);
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:other')).toEqual(cursorModule.emptyScanCursor());
  });

  it('discards legacy cursors for all identities and leaves unrelated preferences intact', async () => {
    const storage = storageFixture();
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    storage.setItem('zsat:scan-cursor:regtest:legacy', JSON.stringify({
      ...cursorModule.emptyScanCursor(), nextHeight: 10, notes: [auditCursorNote],
    }));
    storage.setItem('zsat:scan-cursor:signet:legacy-other', 'malformed legacy data');
    storage.setItem('zerosats.locale', 'zh-CN');
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:legacy')).toEqual(cursorModule.emptyScanCursor());
    expect(storage.length).toBe(1);
    expect(storage.getItem('zerosats.locale')).toBe('zh-CN');
  });

  it('keeps the latest cursor available when persistent storage is unavailable', async () => {
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new DOMException('disabled', 'SecurityError'); },
      setItem: () => { throw new DOMException('disabled', 'SecurityError'); },
      get length() { throw new DOMException('disabled', 'SecurityError'); },
    });
    const cursor = { ...cursorModule.emptyScanCursor(), nextHeight: 7, notes: [auditCursorNote] };
    cursorModule.writeCursor('zsat:scan-cursor:regtest:disabled', cursor);
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:disabled')).toEqual(cursor);
  });

  it('starts from genesis in a new session instead of restoring a partial cursor', async () => {
    storageFixture();
    const currentSession = await import('../src/wallet/scan-cursor');
    currentSession.writeCursor('zsat:scan-cursor:regtest:reload', { ...currentSession.emptyScanCursor(), nextHeight: 8 });
    vi.resetModules();
    const freshSession = await import('../src/wallet/scan-cursor');
    expect(freshSession.readCursor('zsat:scan-cursor:regtest:reload')).toEqual(freshSession.emptyScanCursor());
  });

  it('reports a fixed error if legacy data cannot be cleared', async () => {
    const storage = storageFixture();
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    storage.setItem('zsat:scan-cursor:regtest:cannot-clear', 'legacy');
    storage.removeItem = () => { throw new Error('fixture removal failed'); };
    expect(() => cursorModule.readCursor('zsat:scan-cursor:regtest:cannot-clear'))
      .toThrow(expect.objectContaining({ code: 'SCAN_CACHE_CLEAR_FAILED' }));
  });

  it('does not write a cursor when legacy cleanup fails during a write', async () => {
    const storage = storageFixture();
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    const key = 'zsat:scan-cursor:regtest:failed-write';
    storage.setItem(key, 'legacy');
    const removeItem = storage.removeItem;
    storage.removeItem = () => { throw new Error('fixture removal failed'); };
    expect(() => cursorModule.writeCursor(key, { ...cursorModule.emptyScanCursor(), nextHeight: 5 }))
      .toThrow(expect.objectContaining({ code: 'SCAN_CACHE_CLEAR_FAILED' }));
    storage.removeItem = removeItem;
    expect(cursorModule.readCursor(key).nextHeight).toBe(0);
  });

  it('isolates in-memory cursors for the same identity on different networks', async () => {
    const storage = storageFixture();
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    cursorModule.writeCursor('zsat:scan-cursor:regtest:network-isolation',
      { ...cursorModule.emptyScanCursor(), nextHeight: 4 });
    cursorModule.writeCursor('zsat:scan-cursor:signet:network-isolation',
      { ...cursorModule.emptyScanCursor(), nextHeight: 9 });
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:network-isolation').nextHeight).toBe(4);
    expect(cursorModule.readCursor('zsat:scan-cursor:signet:network-isolation').nextHeight).toBe(9);
    expect(storage.length).toBe(0);
  });

  it('returns a copy so callers cannot mutate the in-memory cursor', async () => {
    storageFixture();
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    const key = 'zsat:scan-cursor:regtest:copy';
    cursorModule.writeCursor(key, { ...cursorModule.emptyScanCursor(), nextHeight: 12 });
    const returnedCursor = cursorModule.readCursor(key);
    returnedCursor.nextHeight = 99;
    expect(cursorModule.readCursor(key).nextHeight).toBe(12);
  });

  it('cleans legacy storage only once during a session', async () => {
    const storage = storageFixture();
    storage.setItem('zerosats.locale', 'en');
    let keyReads = 0;
    const originalKey = storage.key;
    storage.key = (index: number) => {
      keyReads += 1;
      return originalKey(index);
    };
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    const key = 'zsat:scan-cursor:regtest:cleanup-once';
    cursorModule.readCursor(key);
    const keyReadsAfterCleanup = keyReads;
    cursorModule.readCursor(key);
    cursorModule.writeCursor(key, { ...cursorModule.emptyScanCursor(), nextHeight: 5 });
    cursorModule.readCursor(key);
    expect(keyReads).toBe(keyReadsAfterCleanup);
    expect(keyReadsAfterCleanup).toBe(1);
  });

  it('retries legacy cleanup after a failure', async () => {
    const storage = storageFixture();
    storage.setItem('zsat:scan-cursor:regtest:retry', 'legacy');
    const removeItem = storage.removeItem;
    storage.removeItem = () => { throw new Error('fixture removal failed'); };
    vi.resetModules();
    const cursorModule = await import('../src/wallet/scan-cursor');
    expect(() => cursorModule.readCursor('zsat:scan-cursor:regtest:retry'))
      .toThrow(expect.objectContaining({ code: 'SCAN_CACHE_CLEAR_FAILED' }));
    storage.removeItem = removeItem;
    expect(cursorModule.readCursor('zsat:scan-cursor:regtest:retry')).toEqual(cursorModule.emptyScanCursor());
    expect(storage.length).toBe(0);
  });
});
