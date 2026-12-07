import { afterEach, describe, expect, it, vi } from 'vitest';
import { NORMAL_SIGNAL_BLOCKS } from 'zerosats-validator/consensus/params';
import recordedMintStage from './fixtures/node-api-regtest/mint-stage.json';
import { CURRENT_V2, ROOT_A, freshFakeNodes, hold, nodeAnswers } from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));
// Regtest has no guardian period; this stands in for the signet rule, to see which mint values it is given.
vi.mock('../src/api/node-upgrade-proposals', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/api/node-upgrade-proposals')>(),
  upgradeGuardianEnd: (_network: string, mint: { startHeight: number | null; closeHeight: number | null }) =>
    (mint.startHeight ?? 0) + (mint.closeHeight ?? 0) + 1_000,
}));

const proposal = (signalCount: number, implemented: boolean) => ({
  id: `normal:3:900:${'ee'.repeat(32)}:5`, channel: 'normal', V: 3, H: 900, ruleHash: 'ee'.repeat(32),
  proposerStakeTxid: null, status: 'SIGNALING', implemented, firstSignalHeight: 5, windowEndHeight: 5 + NORMAL_SIGNAL_BLOCKS - 1,
  closedHeight: null, signalCount, voteCount: 0, requiredVotes: null,
});
const node = (closeHeight: number, upgrade: Record<string, unknown>) => ({
  ...nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: { ...CURRENT_V2, ...upgrade } }),
  '/mint/stage': { ...recordedMintStage, mintCloseHeight: closeHeight },
});
const lists = (signalCount: number) => ({ proposalCount: 1, proposals: [proposal(signalCount, true)] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Fable review 2026-11-25, C6 and B6: the status page compared the upgrade proposals among the display check's nodes
// (one, while the other is slow), and took the height and the guardian period's inputs from one node.
describe('the status page\'s rule upgrade section', () => {
  it('waits for every node: a proposal only the fast node reports is not shown', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({
      'node-1.test': node(12_096, lists(1)),
      'node-2.test': node(12_096, { proposalCount: 0, proposals: [] }),
    });
    const openNode2 = hold((host) => host === 'node-2.test');
    const { getNodeUpgradeStatus } = await import('../src/api/node-upgrade-status');
    let shown: unknown;
    const status = getNodeUpgradeStatus().then((value) => {
      shown = value;
      return value;
    });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(shown).toBeUndefined();
    openNode2();
    const { proposals } = await status;
    expect(proposals).toMatchObject({ proposals: [], comparedNodeCount: 2, malformedNodeCount: 0,
      disagreement: true });
  });

  it('takes the guardian end from the mint close two thirds of the nodes report alike, else shows none', async () => {
    freshFakeNodes({ 'node-1.test': node(12_096, lists(1)), 'node-2.test': node(12_096, lists(1)) });
    let { getNodeUpgradeStatus } = await import('../src/api/node-upgrade-status');
    const agreed = await getNodeUpgradeStatus();
    expect(agreed.height).toBe(10);
    expect(agreed.guardianEndHeight).toBe(13_096);
    freshFakeNodes({ 'node-1.test': node(12_096, lists(1)), 'node-2.test': node(50, lists(1)) });
    ({ getNodeUpgradeStatus } = await import('../src/api/node-upgrade-status'));
    expect((await getNodeUpgradeStatus()).guardianEndHeight).toBeNull();
  });
});
