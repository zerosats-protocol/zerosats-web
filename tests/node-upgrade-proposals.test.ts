import { describe, expect, it } from 'vitest';
import { validateUpgrade } from '../src/api/node-upgrade';
import { upgradeGuardianEnd, validateUpgradeProposals } from '../src/api/node-upgrade-proposals';

const RULE_HASH = 'ab340f2857215892d8563613ef12e88f242587e9836cd880d20c3e9d9a851bda';
const NODE_1_STAKE = '7fa50975fe163c69f4624015a95a682699736764adfd12264e2a2ea81695b09c';
// Node 1's /status.upgrade.proposals[0] at block 332,173 (signet, 2026-11-23): the normal rule version 2 proposal.
const NORMAL_V2 = {
  id: `normal:2:334319:${RULE_HASH}:332161`, channel: 'normal', V: 2, H: 334_319, ruleHash: RULE_HASH,
  proposerStakeTxid: NODE_1_STAKE, status: 'SIGNALING', implemented: true, firstSignalHeight: 332_161,
  windowEndHeight: 333_168, closedHeight: null, signalCount: 1, voteCount: 0, requiredVotes: null,
};
// The emergency proposal node 1 opens next: 144 signalling blocks, H = first signal + 288.
const EMERGENCY_V2 = { ...NORMAL_V2, id: `emergency:2:332462:${RULE_HASH}:332174`, channel: 'emergency',
  H: 332_462, firstSignalHeight: 332_174, windowEndHeight: 332_317 };
const UPGRADE = {
  runningVersion: 2, status: 'CURRENT', requiredUpgrade: null, lockedUpgrade: null, quietPeriod: false,
};

function invalidField(list: unknown, proposalCount = 1): string | undefined {
  try {
    validateUpgradeProposals({ proposals: list, proposalCount });
  } catch (error) {
    return (error as { field?: string }).field;
  }
  return undefined;
}

describe('the upgrade proposals a node reports in /status', () => {
  it('keeps the list and its total, field for field', () => {
    const upgrade = validateUpgrade({ ...UPGRADE, proposalCount: 40, proposals: [EMERGENCY_V2, NORMAL_V2] });
    expect(upgrade).toEqual({ ...UPGRADE, proposalList: { proposalCount: 40, proposals: [EMERGENCY_V2, NORMAL_V2] } });
    expect(validateUpgradeProposals(upgrade?.proposalList as never))
      .toEqual({ proposalCount: 40, proposals: [EMERGENCY_V2, NORMAL_V2] });
  });

  it('reads the list only on the status page: a malformed one never makes the node unusable', () => {
    const malformed = { ...UPGRADE, proposalCount: 1, proposals: [{ ...NORMAL_V2, status: 'EXPIRED' }] };
    expect(validateUpgrade(malformed)?.status).toBe('CURRENT');
  });

  it('has no list for a node that sends none, and an empty one for a node with no proposal', () => {
    expect(validateUpgrade(UPGRADE)).toEqual(UPGRADE);
    // Validator 4f68efee0: an uncapped list without a total or proposers. It is not read, and the node stays usable.
    const { proposerStakeTxid: _left, ...oldShape } = NORMAL_V2;
    expect(validateUpgrade({ ...UPGRADE, proposals: [oldShape] })).toEqual(UPGRADE);
    expect(validateUpgradeProposals({ proposalCount: 0, proposals: [] })).toEqual({ proposalCount: 0, proposals: [] });
  });

  it('takes a proposal without a proposer and a closed one with its votes', () => {
    const failed = { ...NORMAL_V2, proposerStakeTxid: null, status: 'FAILED', closedHeight: 333_168,
      signalCount: 0, voteCount: 1, requiredVotes: 2 };
    expect(validateUpgradeProposals({ proposals: [failed], proposalCount: 1 })?.proposals).toEqual([failed]);
  });

  it('refuses a list that is missing, too long or repeats a proposal, or a total below its length', () => {
    expect(() => validateUpgradeProposals({ proposalCount: 1, proposals: undefined })).toThrow(expect.objectContaining({
      code: 'INVALID_RESPONSE', field: 'status.upgrade.proposals' }));
    const many = Array.from({ length: 33 }, (_value, index) => ({ ...NORMAL_V2, firstSignalHeight: index,
      windowEndHeight: index + 1_007, id: `normal:2:334319:${RULE_HASH}:${index}` }));
    expect(invalidField(many, 33)).toBe('status.upgrade.proposals');
    expect(invalidField([NORMAL_V2, NORMAL_V2], 2)).toBe('status.upgrade.proposals');
    expect(invalidField([NORMAL_V2, EMERGENCY_V2], 1)).toBe('status.upgrade.proposalCount');
  });

  // B1 (Fable review 2026-11-25): consensus takes V from 0 to 65,535 and H from 0 to 4,294,967,295 in a signal. A
  // DIGEST proposing V = 0 made every node's list malformed here, and the section showed no proposal at all.
  it('keeps a proposal anywhere in the ranges consensus accepts, V = 0 and the largest H included', () => {
    const edges = [
      { ...NORMAL_V2, V: 0, id: `normal:0:334319:${RULE_HASH}:332161` },
      { ...EMERGENCY_V2, V: 65_535, H: 0xffff_ffff, id: `emergency:65535:4294967295:${RULE_HASH}:332174` },
    ];
    expect(validateUpgradeProposals({ proposals: edges, proposalCount: 2 }).proposals).toEqual(edges);
  });

  it('refuses a proposal with a field out of its range', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ channel: 'fast' }, 'channel'],
      [{ status: 'EXPIRED' }, 'status'],
      [{ implemented: 'yes' }, 'implemented'],
      [{ V: 65_536, id: `normal:65536:334319:${RULE_HASH}:332161` }, 'V'],
      [{ V: -1, id: `normal:-1:334319:${RULE_HASH}:332161` }, 'V'],
      [{ H: -1 }, 'H'],
      [{ H: 2 ** 32, id: `normal:2:${2 ** 32}:${RULE_HASH}:332161` }, 'H'],
      [{ ruleHash: RULE_HASH.toUpperCase() }, 'ruleHash'],
      [{ proposerStakeTxid: 'node-1' }, 'proposerStakeTxid'],
      [{ closedHeight: 1.5 }, 'closedHeight'],
      [{ signalCount: -1 }, 'signalCount'],
      [{ voteCount: null }, 'voteCount'],
      [{ requiredVotes: '2' }, 'requiredVotes'],
    ];
    for (const [change, field] of cases) {
      expect(invalidField([{ ...NORMAL_V2, ...change }]), field).toBe(`status.upgrade.proposals.0.${field}`);
    }
  });

  it('refuses a window that is not its lane\'s and an id that does not name the proposal', () => {
    expect(invalidField([{ ...NORMAL_V2, windowEndHeight: 332_304 }])).toBe('status.upgrade.proposals.0.windowEndHeight');
    expect(invalidField([{ ...EMERGENCY_V2, windowEndHeight: 333_181 }]))
      .toBe('status.upgrade.proposals.0.windowEndHeight');
    expect(invalidField([{ ...NORMAL_V2, H: 334_320 }])).toBe('status.upgrade.proposals.0.id');
  });
});

describe('the last block in which the anchor node alone decides on upgrades', () => {
  it('runs 78,840 blocks from the MINT start, or 26,280 blocks past a sell-out when that comes first', () => {
    // Signet: MINT from 330,980 for 144 blocks, closed by its timeout at 331,124.
    expect(upgradeGuardianEnd('signet', { startHeight: 330_980, closeHeight: 331_124, durationBlocks: 144 }))
      .toBe(409_820);
    expect(upgradeGuardianEnd('signet', { startHeight: 330_980, closeHeight: null, durationBlocks: 144 }))
      .toBe(409_820);
    // Sold out at 331,000, before the timeout.
    expect(upgradeGuardianEnd('signet', { startHeight: 330_980, closeHeight: 331_000, durationBlocks: 144 }))
      .toBe(357_280);
  });

  it('has none on regtest or before the MINT start is known', () => {
    expect(upgradeGuardianEnd('regtest', { startHeight: 200, closeHeight: 210, durationBlocks: 144 })).toBeNull();
    expect(upgradeGuardianEnd('signet', { startHeight: null, closeHeight: null, durationBlocks: 144 })).toBeNull();
  });
});
