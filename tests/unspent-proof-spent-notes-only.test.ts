import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Scan v2, item 5 (CTO, DESIGN-SCAN-V2 §7.4): the unspent proof asks only for the notes a transaction is about to
// spend. Asking for every spendable note would let the node link all of this wallet's notes, and recognise each one
// when it is spent later.
const node = vi.hoisted(() => ({ asked: [] as string[][], askedOn: [] as string[], agreeing: 2,
  urls: [] as string[] }));
vi.mock('../src/build-mode', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/build-mode')>(),
  get NODE_URLS() { return node.urls; },
}));
const TIP = { height: 40, blockHash: 'ab'.repeat(32), stateRoot: 'cd'.repeat(32) };
vi.mock('../src/api/node-data-source', () => {
  const client = (url: string) => ({ url, get: async (path: string) => {
    const nullifiers = new URLSearchParams(path.slice(path.indexOf('?') + 1)).getAll('item')
      .map((item) => JSON.parse(item.slice('nullifiers:'.length)) as string);
    node.asked.push(nullifiers);
    node.askedOn.push(url);
    return { ok: true, ...TIP, items: nullifiers.map((key) => ({ group: 'nullifiers', key, present: false })) };
  } });
  return { getAgreeingNodesForWallet: async () => ({ nodes: [{ client: client('https://a.test') },
    { client: client('https://quoting.test') }].slice(0, node.agreeing) }) };
});
vi.mock('../src/wallet/verify-buy-deps', () => ({ agreedTip: async () => TIP }));
vi.mock('zerosats-validator/consensus/browser', async (importOriginal) => ({
  ...await importOriginal<typeof import('zerosats-validator/consensus/browser')>(),
  verifyStateProof: (response: unknown) => response,
}));
vi.mock('../src/wallet/note-spend-keys', () => ({
  createSpendKeyLookup: () => ({ find: async () => ({ kind: 'wallet' }) }),
  spendSecretFor: async () => 'secret',
}));
const { resolveSelectedInputs } = await import('../src/wallet/node-transaction-shared');

describe('the unspent proof before a spend', () => {
  it('names only the nullifiers of the notes the transaction spends', async () => {
    const notes = Array.from({ length: 10 }, (_value, index) => ({
      commitment: `c${index}`, nullifier: String(100 + index), ownerPk: '7', spent: false as const,
    }));
    await resolveSelectedInputs([notes[3], notes[8]], notes, {} as Parameters<typeof resolveSelectedInputs>[2]);
    expect(node.asked).toEqual([['103', '108']]);
  });

  // Seventeenth review L-3: a relay quote proves nothing yet; the confirmed relayed transfer asks the quoting node only.
  it('is left to the confirmed transfer for a relay quote, and asks only the node that quoted it', async () => {
    node.asked.length = 0;
    node.askedOn.length = 0;
    const notes = [{ commitment: 'c1', nullifier: '201', ownerPk: '7', spent: false as const }];
    const wallet = {} as Parameters<typeof resolveSelectedInputs>[2];
    await resolveSelectedInputs(notes, notes, wallet, notes, 'later');
    expect(node.asked).toEqual([]);
    await resolveSelectedInputs(notes, notes, wallet, notes, { onNode: 'https://quoting.test' });
    expect(node.askedOn).toEqual(['https://quoting.test']);
    await expect(resolveSelectedInputs(notes, notes, wallet, notes, { onNode: 'https://not-agreeing.test' }))
      .rejects.toMatchObject({ code: 'NOTE_SPENT_UNCHECKED' });
  });

  // Seventeenth review N-3: the proof's own full check found one agreeing node in a two-node build.
  it('stops when only one node agrees in a build configured with two', async () => {
    const notes = [{ commitment: 'c1', nullifier: '301', ownerPk: '7', spent: false as const }];
    const wallet = {} as Parameters<typeof resolveSelectedInputs>[2];
    node.urls = ['https://a.test', 'https://quoting.test'];
    node.agreeing = 1;
    try {
      await expect(resolveSelectedInputs(notes, notes, wallet)).rejects.toMatchObject({
        code: 'SINGLE_NODE_SPEND_BLOCKED' });
      node.agreeing = 2;
      await expect(resolveSelectedInputs(notes, notes, wallet)).resolves.toHaveLength(1);
      node.urls = ['https://a.test'];
      node.agreeing = 1;
      await expect(resolveSelectedInputs(notes, notes, wallet)).resolves.toHaveLength(1);
    } finally {
      node.urls = [];
      node.agreeing = 2;
    }
  });

  // The flows that read the spendable notes are the ones that spend them; each must resolve its inputs where the
  // proof is taken, so a new flow cannot skip it.
  it('is taken by every flow that spends notes', () => {
    const wallet = join(__dirname, '../src/wallet');
    const spending = readdirSync(wallet).filter((file) => file.endsWith('.ts')
      && readFileSync(join(wallet, file), 'utf8').includes('readSpendableWalletNotes(')
      && file !== 'spendable-wallet-notes.ts');
    expect(spending.length).toBeGreaterThanOrEqual(5);
    for (const file of spending) {
      expect(readFileSync(join(wallet, file), 'utf8'), file).toContain('resolveSelectedInputs(');
    }
  });
});
