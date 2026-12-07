import { describe, expect, it, vi } from 'vitest';

// CTO 2026-11-30 (scan v2, decision 2): the rule follows the nodes the build is configured with, not the pool.
const build = vi.hoisted(() => ({ urls: [] as string[], agreeing: 2 }));
vi.mock('../src/build-mode', () => ({ get NODE_URLS() { return build.urls; } }));
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: Array.from({ length: build.agreeing }, () => ({ client: {} })) }),
}));
const { requireSecondNode, secondNodeRequired } = await import('../src/wallet/second-node-rule');
const { requireAgreedNoteRoot } = await import('../src/wallet/agreed-note-root');
const { emptyScanCursor } = await import('../src/wallet/scan-cursor');

const configure = (count: number) => build.urls.splice(0, build.urls.length,
  ...Array.from({ length: count }, (_value, index) => `https://node-${index + 1}.test`));

describe('whether a spend or MINT needs a second node', () => {
  it('does with two or more configured nodes, and not with one', () => {
    configure(2);
    expect(secondNodeRequired()).toBe(true);
    configure(1);
    expect(secondNodeRequired()).toBe(false);
  });

  // Scan v2, item 7; mainnet checklist M3: a pool shrunk to one node did not pause spending.
  it('stops with one agreeing node or a scan no other node confirmed, where two nodes are configured', () => {
    configure(2);
    const blocked = { code: 'SINGLE_NODE_SPEND_BLOCKED' };
    expect(() => requireSecondNode({ rootConfirmed: true }, 1)).toThrow(expect.objectContaining(blocked));
    expect(() => requireSecondNode({ rootConfirmed: false }, 2)).toThrow(expect.objectContaining(blocked));
    expect(() => requireSecondNode({}, 2)).toThrow(expect.objectContaining(blocked));
    expect(() => requireSecondNode({ rootConfirmed: true }, 2)).not.toThrow();
    configure(1);
    expect(() => requireSecondNode({ rootConfirmed: false }, 1)).not.toThrow();
  });

  it('is applied before the root check every spend runs', async () => {
    configure(2);
    build.agreeing = 1;
    const cursor = { ...emptyScanCursor(), rootConfirmed: true };
    await expect(requireAgreedNoteRoot(cursor)).rejects.toMatchObject({ code: 'SINGLE_NODE_SPEND_BLOCKED' });
    // With two agreeing nodes the spend goes on to the root check (which this cursor, with no tree, fails).
    build.agreeing = 2;
    await expect(requireAgreedNoteRoot(cursor)).rejects.toMatchObject({ code: 'TRANSFER_NOTES_CHANGED' });
  });

  // M13 round 3: with the other node not answering, the balance did not say it came from one node.
  it('leaves a scan with no other node to ask unchecked where two nodes are configured', async () => {
    const { checkScanRoot } = await import('../src/wallet/agreed-note-root');
    configure(2);
    await expect(checkScanRoot(emptyScanCursor(), [])).resolves.toBe('unchecked');
    configure(1);
    await expect(checkScanRoot(emptyScanCursor(), [])).resolves.toBe('confirmed');
  });
});

