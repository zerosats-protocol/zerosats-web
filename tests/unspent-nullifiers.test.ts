import { beforeEach, describe, expect, it, vi } from 'vitest';

// Scan v2, item 5: before a spend, one agreeing node proves the notes' nullifiers absent from the agreed state. The
// validator's verifyStateProof has its own tests; here it stands in as `verify`, so each verdict can be chosen.
const scan = vi.hoisted(() => ({ forgotten: 0 }));
vi.mock('../src/api/node-wallet-balance', () => ({ forgetNodeWalletScan: () => { scan.forgotten += 1; } }));
const { requireUnspentNotes } = await import('../src/wallet/unspent-nullifiers');
type Deps = NonNullable<Parameters<typeof requireUnspentNotes>[1]>;

const TIP = { height: 40, blockHash: 'ab'.repeat(32), stateRoot: 'cd'.repeat(32) };
type Verdict = ReturnType<Deps['verify']>;
const proofAt = (nullifiers: readonly string[], present = false, at: Partial<typeof TIP> = {}): Verdict => ({
  ok: true, ...TIP, ...at, items: nullifiers.map((key) => ({ group: 'nullifiers', key, present, value: null })),
});
const notes = (...nullifiers: string[]) => nullifiers.map((nullifier) => ({ commitment: `c${nullifier}`, nullifier }));

// A node answering each /state-proof request with `answer(the nullifiers it asked for)`.
function node(answer: (asked: string[]) => Verdict | 'offline') {
  const asked: string[][] = [];
  return { asked, get: async (path: string) => {
    const items = new URLSearchParams(path.slice(path.indexOf('?') + 1)).getAll('item');
    expect(path.startsWith('/state-proof?')).toBe(true);
    const nullifiers = items.map((item) => JSON.parse(item.slice('nullifiers:'.length)) as string);
    asked.push(nullifiers);
    const verdict = answer(nullifiers);
    if (verdict === 'offline') throw new TypeError('Failed to fetch');
    return verdict;
  } };
}
const deps = (...nodes: ReturnType<typeof node>[]): Deps => ({
  nodes, tip: async () => TIP, verify: (response) => response as Verdict,
});

beforeEach(() => {
  scan.forgotten = 0;
});

describe('the proof that a spend\'s notes are unspent', () => {
  it('holds when a node proves every nullifier absent at the agreed tip', async () => {
    const first = node((asked) => proofAt(asked));
    await expect(requireUnspentNotes(notes('11', '12'), deps(first))).resolves.toBeUndefined();
    expect(first.asked).toEqual([['11', '12']]);
  });

  it('asks for at most 32 nullifiers a request', async () => {
    const first = node((asked) => proofAt(asked));
    const many = Array.from({ length: 33 }, (_value, index) => String(index + 1));
    await requireUnspentNotes(notes(...many), deps(first));
    expect(first.asked.map((batch) => batch.length)).toEqual([32, 1]);
  });

  // DESIGN-SCAN-V2 section 5, case 6: a proof whose sibling hashes were changed does not verify.
  it('asks one more node when a proof does not verify, and stops when that one fails too', async () => {
    const forged = node(() => ({ ok: false, code: 'STATE_PROOF_GROUP_ROOT_MISMATCH' }));
    const honest = node((asked) => proofAt(asked));
    await expect(requireUnspentNotes(notes('11'), deps(forged, honest))).resolves.toBeUndefined();
    const third = node((asked) => proofAt(asked));
    await expect(requireUnspentNotes(notes('11'), deps(forged, node(() => 'offline'), third)))
      .rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
    expect(third.asked).toEqual([]);
  });

  // Case 7: a true proof from an older state (before the note was spent) is not the agreed state.
  it('refuses a proof of another block or state root, asking once more when the height differs', async () => {
    const stale = node((asked) => proofAt(asked, false, { height: 39 }));
    await expect(requireUnspentNotes(notes('11'), deps(stale))).rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
    expect(stale.asked).toHaveLength(2);
    const otherRoot = node((asked) => proofAt(asked, false, { stateRoot: 'ee'.repeat(32) }));
    await expect(requireUnspentNotes(notes('11'), deps(otherRoot))).rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
    const otherBlock = node((asked) => proofAt(asked, false, { blockHash: 'ff'.repeat(32) }));
    await expect(requireUnspentNotes(notes('11'), deps(otherBlock))).rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
  });

  it('refuses a proof that leaves a nullifier out', async () => {
    const partial = node((asked) => proofAt(asked.slice(1)));
    await expect(requireUnspentNotes(notes('11', '12'), deps(partial)))
      .rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
  });

  it('stops and scans again when the proof shows a note already spent', async () => {
    const spent = node((asked) => proofAt(asked, true));
    await expect(requireUnspentNotes(notes('11'), deps(spent))).rejects.toMatchObject({ code: 'NOTE_ALREADY_SPENT' });
    expect(scan.forgotten).toBe(1);
  });

  it('refuses a note without a nullifier, and needs no proof for no notes', async () => {
    const first = node((asked) => proofAt(asked));
    await expect(requireUnspentNotes([{ commitment: 'c1' }], deps(first)))
      .rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
    await expect(requireUnspentNotes([], deps(first))).resolves.toBeUndefined();
    expect(first.asked).toEqual([]);
  });
});
