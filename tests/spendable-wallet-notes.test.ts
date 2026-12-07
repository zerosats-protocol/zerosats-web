import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rootCheck: vi.fn(async () => undefined) }));
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletSpendState: async () => ({
    cursor: { notes: [
      { commitment: 'shown', spent: false }, { commitment: 'not-shown', spent: false },
    ] },
    availableCommitments: new Set(['shown']),
  }),
}));
vi.mock('../src/wallet/agreed-note-root', () => ({ requireAgreedNoteRoot: mocks.rootCheck }));

const { readSpendableWalletNotes } = await import('../src/wallet/spendable-wallet-notes');
const wallet = { ownerPk: '4242', seed: 'ab'.repeat(32) };

describe('the notes every spend starts from', () => {
  it('are the notes the balance counted, once the nodes agree on the note tree root', async () => {
    const { notes } = await readSpendableWalletNotes(wallet);
    expect(notes.map((note) => note.commitment)).toEqual(['shown']);
    expect(mocks.rootCheck).toHaveBeenCalledTimes(1);
  });

  it('are not handed out while the nodes do not agree on that root', async () => {
    mocks.rootCheck.mockRejectedValueOnce(Object.assign(new Error('1 of 2'), { code: 'NOTE_ROOT_NOT_AGREED' }));
    await expect(readSpendableWalletNotes(wallet)).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
  });
});
