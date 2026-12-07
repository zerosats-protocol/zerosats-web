import { describe, expect, it } from 'vitest';
import type { UpgradeProposal } from '../src/api/node-upgrade-proposals';
import { agreeOnUpgradeProposals } from '../src/api/upgrade-proposal-agreement';

const RULE_HASH = 'ab340f2857215892d8563613ef12e88f242587e9836cd880d20c3e9d9a851bda';
const NORMAL_V2: UpgradeProposal = {
  id: `normal:2:334319:${RULE_HASH}:332161`, channel: 'normal', V: 2, H: 334_319, ruleHash: RULE_HASH,
  proposerStakeTxid: '7f'.repeat(32), status: 'SIGNALING', implemented: true, firstSignalHeight: 332_161,
  windowEndHeight: 333_168, closedHeight: null, signalCount: 1, voteCount: 0, requiredVotes: null,
};
const EMERGENCY_V2: UpgradeProposal = { ...NORMAL_V2, id: `emergency:2:332462:${RULE_HASH}:332174`,
  channel: 'emergency', H: 332_462, firstSignalHeight: 332_174, windowEndHeight: 332_317 };
const list = (...proposals: UpgradeProposal[]) => ({ proposalCount: proposals.length, proposals });
const NORMAL_LIST = { proposalCount: 1, proposals: [NORMAL_V2] };
// A proposal as the page shows it: its chain fields, and how many of the nodes reporting it implement its rules.
const agreed = ({ implemented: _implemented, ...chain }: UpgradeProposal, implementedNodeCount: number,
  reportingNodeCount = implementedNodeCount) => ({ ...chain, implementedNodeCount, reportingNodeCount });

describe('the upgrade proposals the status page shows come from the agreeing nodes, not one node', () => {
  it('shows what both nodes report alike', () => {
    expect(agreeOnUpgradeProposals([list(NORMAL_V2), list(NORMAL_V2)])).toEqual({
      proposals: [agreed(NORMAL_V2, 2)], proposalCount: 1, listedCount: 1, comparedNodeCount: 2, agreeingNodeCount: 2,
      malformedNodeCount: 0, disagreement: false,
    });
  });

  it('shows nothing one of two nodes reports alone, and flags it', () => {
    // Node 1 has just seen the block with the emergency signal; node 2 has not.
    expect(agreeOnUpgradeProposals([list(EMERGENCY_V2, NORMAL_V2), list(NORMAL_V2)])).toEqual({
      proposals: [agreed(NORMAL_V2, 2)], proposalCount: null, listedCount: null, comparedNodeCount: 2,
      agreeingNodeCount: 2, malformedNodeCount: 0,
      disagreement: true,
    });
    // One more signal on one node: the record differs, so neither version is shown.
    const moreSignals = { ...NORMAL_V2, signalCount: 2 };
    expect(agreeOnUpgradeProposals([list(moreSignals), list(NORMAL_V2)])).toMatchObject({
      proposals: [], proposalCount: 1, disagreement: true,
    });
  });

  it('follows two of three nodes and still flags the third', () => {
    const cancelled = { ...NORMAL_V2, status: 'CANCELLED_BY_EMERGENCY' as const, closedHeight: 332_317 };
    expect(agreeOnUpgradeProposals([list(cancelled), list(cancelled), list(NORMAL_V2)])).toEqual({
      proposals: [agreed(cancelled, 2)], proposalCount: 1, listedCount: 1, comparedNodeCount: 3,
      agreeingNodeCount: 3, malformedNodeCount: 0,
      disagreement: true,
    });
  });

  it('takes a single node\'s list as it is, and has no view when no node sends a list', () => {
    expect(agreeOnUpgradeProposals([list(EMERGENCY_V2, NORMAL_V2)])).toEqual({
      proposals: [agreed(EMERGENCY_V2, 1), agreed(NORMAL_V2, 1)], proposalCount: 2, listedCount: 2,
      comparedNodeCount: 1, agreeingNodeCount: 1,
      malformedNodeCount: 0, disagreement: false,
    });
    expect(agreeOnUpgradeProposals([])).toBeNull();
    expect(agreeOnUpgradeProposals([null, null])).toBeNull();
  });

  it('compares the lists it has and counts the agreeing nodes on older software that send none', () => {
    expect(agreeOnUpgradeProposals([list(NORMAL_V2), null, list(NORMAL_V2)])).toEqual({
      proposals: [agreed(NORMAL_V2, 2)], proposalCount: 1, listedCount: 1, comparedNodeCount: 2,
      agreeingNodeCount: 3, malformedNodeCount: 0,
      disagreement: false,
    });
  });

  it('counts a malformed list against every proposal and flags it', () => {
    const malformed = { proposalCount: 1, proposals: [{ ...NORMAL_V2, windowEndHeight: 0 }] };
    expect(agreeOnUpgradeProposals([list(NORMAL_V2), list(NORMAL_V2), malformed])).toEqual({
      proposals: [agreed(NORMAL_V2, 2)], proposalCount: 1, listedCount: 1, comparedNodeCount: 3,
      agreeingNodeCount: 3, malformedNodeCount: 1,
      disagreement: true,
    });
    expect(agreeOnUpgradeProposals([list(NORMAL_V2), malformed])).toMatchObject({ proposals: [],
      proposalCount: null, malformedNodeCount: 1, disagreement: true });
    expect(agreeOnUpgradeProposals([malformed])).toMatchObject({ proposals: [], disagreement: true });
  });

  // B2 (Fable review 2026-11-25): `implemented` is each node's own software. While nodes upgrade it differs, and
  // comparing it made the proposal disappear from the page.
  it('agrees on the chain fields only, and counts the nodes that implement the proposal', () => {
    const notYet = { ...NORMAL_V2, implemented: false };
    expect(agreeOnUpgradeProposals([list(NORMAL_V2), list(notYet)])).toEqual({
      proposals: [agreed(NORMAL_V2, 1, 2)], proposalCount: 1, listedCount: 1, comparedNodeCount: 2,
      agreeingNodeCount: 2,
      malformedNodeCount: 0, disagreement: false,
    });
  });

  it('agrees on the total separately from the listed proposals', () => {
    const capped = { proposalCount: 40, proposals: [NORMAL_V2] };
    expect(agreeOnUpgradeProposals([capped, capped, { ...capped, proposalCount: 41 }])).toMatchObject({
      proposals: [agreed(NORMAL_V2, 3)], proposalCount: 40, disagreement: true,
    });
  });
});

// B9 (Fable review 2026-11-25): lists of any shape a node can send count as malformed; none stops the status page.
describe('a proposal list of an unexpected shape', () => {
  it('is counted as malformed, never thrown', () => {
    const throwingId = { ...NORMAL_V2, id: { toString() { throw new Error('x'); } } };
    const weird: unknown[] = [
      { proposalCount: 1, proposals: [null] }, { proposalCount: 1, proposals: [[]] },
      { proposalCount: 1, proposals: 'x' }, { proposalCount: '1', proposals: [] },
      { proposalCount: 1, proposals: [throwingId] }, { proposalCount: 1, proposals: [Object.create(null)] },
      { proposalCount: 1e308, proposals: [] }, { proposalCount: 0, proposals: { length: 0 } },
    ];
    for (const list of weird) {
      expect(agreeOnUpgradeProposals([list as never, NORMAL_LIST])).toMatchObject({ malformedNodeCount: 1,
        disagreement: true });
    }
  });
});
