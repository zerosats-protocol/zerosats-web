import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from '../src/wallet/view-key-indexes';
import { scanWithViewKeyGap } from '../src/wallet/view-key-scanner';

const GAP = 20;
const wallet = { seedHex: '44'.repeat(32), ownerPk: '9001', spendSecret: '7', viewSecretHex: '55'.repeat(32) };

// A chain scan that finds a note only when the key list reaches the note's view key index, as the validator's does.
function chainWithNotesAt(noteIndexes: number[]) {
  const windows: Array<{ lastIndex: number; changeViewKeyIndexes: number[] }> = [];
  const scan = async (window: { keys: Array<{ index: number }>; changeViewKeyIndexes: number[] }) => {
    const lastIndex = Math.max(...window.keys.map((key) => key.index));
    windows.push({ lastIndex, changeViewKeyIndexes: [...window.changeViewKeyIndexes].sort((a, b) => a - b) });
    return {
      notes: noteIndexes.filter((index) => index <= lastIndex).map((index) => ({
        commitment: String(1000 + index),
        viewKeyIndex: index,
        change: window.changeViewKeyIndexes.includes(index),
      })),
    };
  };
  return { scan, windows };
}

describe('view key gap scan', () => {
  beforeEach(() => globalThis.localStorage?.clear());

  it('finds the change notes of a restored wallet past the first twenty view keys', async () => {
    const identity = { ownerPk: '9101' };
    const { scan, windows } = chainWithNotesAt([5, 22, 41]);
    const result = await scanWithViewKeyGap({ ...wallet, ...identity }, 'regtest', GAP, scan);

    expect(result.notes.map((note) => note.viewKeyIndex)).toEqual([5, 22, 41]);
    // Like a browser that made these transactions itself: each one is reported as the wallet's own change.
    expect(result.notes.every((note) => note.change)).toBe(true);
    expect(windows.map((window) => window.lastIndex)).toEqual([20, 25, 42, 61]);
    expect(await getUsedViewKeyIndexes('regtest', identity)).toEqual([5, 22, 41]);
  });

  it('does not look past the gap: a note more than twenty indexes after the last one found stays unseen', async () => {
    const identity = { ownerPk: '9102' };
    const { scan, windows } = chainWithNotesAt([3, 24]);
    const result = await scanWithViewKeyGap({ ...wallet, ...identity }, 'regtest', GAP, scan);

    expect(result.notes.map((note) => note.viewKeyIndex)).toEqual([3]);
    expect(windows.map((window) => window.lastIndex)).toEqual([20, 23]);
  });

  it('scans once when every note is under an index this browser already recorded', async () => {
    const identity = { ownerPk: '9103' };
    await recordUsedViewKeyIndex('regtest', identity, 1);
    await recordUsedViewKeyIndex('regtest', identity, 2);
    const { scan, windows } = chainWithNotesAt([1, 2]);
    await scanWithViewKeyGap({ ...wallet, ...identity }, 'regtest', GAP, scan);

    expect(windows).toEqual([{ lastIndex: 22, changeViewKeyIndexes: [1, 2] }]);
  });

  it('ignores an index no key of the scan could have opened, such as one a node attached to a record', async () => {
    const identity = { ownerPk: '9105' };
    let scans = 0;
    const result = await scanWithViewKeyGap({ ...wallet, ...identity }, 'regtest', GAP, async () => {
      scans += 1;
      return { notes: [{ commitment: '1', viewKeyIndex: 500_000 }, { commitment: '2', viewKeyIndex: 21 }] };
    });

    expect(scans).toBe(1);
    expect(result.notes).toHaveLength(2);
    expect(await getUsedViewKeyIndexes('regtest', identity)).toEqual([]);
  });

  it('ends when the browser cannot store the indexes it found', async () => {
    const identity = { ownerPk: '9106' };
    // A store that holds an older list and refuses every write: what it returns never includes a new index.
    vi.stubGlobal('localStorage', {
      getItem: () => '[1]',
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError');
      },
      clear: () => undefined,
    });
    try {
      const { scan, windows } = chainWithNotesAt([1, 5, 24]);
      const result = await scanWithViewKeyGap({ ...wallet, ...identity }, 'regtest', GAP, scan);
      expect(result.notes.map((note) => note.viewKeyIndex)).toEqual([1, 5, 24]);
      expect(windows.map((window) => window.lastIndex)).toEqual([21, 25, 44]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('ignores a note under the identity key (index 0) or without an index', async () => {
    const identity = { ownerPk: '9104' };
    let scans = 0;
    const result = await scanWithViewKeyGap({ ...wallet, ...identity }, 'regtest', GAP, async () => {
      scans += 1;
      return { notes: [{ commitment: '1', viewKeyIndex: 0 }, { commitment: '2' }] };
    });

    expect(scans).toBe(1);
    expect(result.notes).toHaveLength(2);
    expect(await getUsedViewKeyIndexes('regtest', identity)).toEqual([]);
  });
});
