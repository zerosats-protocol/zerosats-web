import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import type { ApiUpgradeStatus } from '../src/api/types';
import type { UpgradeProposal } from '../src/api/node-upgrade-proposals';
import type { AgreedUpgradeProposal } from '../src/api/upgrade-proposal-agreement';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { StatusUpgradeSection } from '../src/pages/StatusUpgradeSection';
import {
  CLOSED_PROPOSALS_SHOWN,
  orderUpgradeProposals,
  upgradeHelpParagraphs,
  upgradeProposalCells,
} from '../src/pages/status-upgrade-proposals';

function translator(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
}

const RULE_HASH = 'ab340f2857215892d8563613ef12e88f242587e9836cd880d20c3e9d9a851bda';
const NODE_1_STAKE = '7fa50975fe163c69f4624015a95a682699736764adfd12264e2a2ea81695b09c';
// Signet, block 332,173: the normal rule version 2 proposal node 1 opened at 332,161.
const NORMAL_V2: AgreedUpgradeProposal = {
  id: `normal:2:334319:${RULE_HASH}:332161`, channel: 'normal', V: 2, H: 334_319, ruleHash: RULE_HASH,
  proposerStakeTxid: NODE_1_STAKE, status: 'SIGNALING', implementedNodeCount: 2, reportingNodeCount: 2,
  firstSignalHeight: 332_161,
  windowEndHeight: 333_168, closedHeight: null, signalCount: 1, voteCount: 0, requiredVotes: null,
};
const EMERGENCY_V2: AgreedUpgradeProposal = { ...NORMAL_V2, id: `emergency:2:332462:${RULE_HASH}:332174`,
  channel: 'emergency', H: 332_462, firstSignalHeight: 332_174, windowEndHeight: 332_317 };
const HEIGHT = 332_173;
const NOW = new Date('2026-11-23T14:00:00Z');
const apiUrlsByStake = new Map([[NODE_1_STAKE, 'https://198.51.100.1:8443']]);
// Signet's guardian period: MINT from 330,980, closed by its timeout, so the hard cap of 78,840 blocks applies.
const SIGNET_GUARDIAN_END = 409_820;

const proposal = (status: UpgradeProposal['status'], firstSignalHeight: number, closedHeight: number | null = null) =>
  ({ ...NORMAL_V2, status, firstSignalHeight, windowEndHeight: firstSignalHeight + 1_007, closedHeight,
    id: `normal:2:334319:${RULE_HASH}:${firstSignalHeight}` });

describe('the order of the upgrade proposals', () => {
  it('lists the open ones first, the emergency lane ahead, then the most recently closed ones', () => {
    const locked = proposal('LOCKED_IN', 320_000, 321_007);
    const active = proposal('ACTIVE', 300_000, 301_007);
    const closed = [proposal('FAILED', 310_000, 311_007), proposal('CANCELLED_BY_LOCK', 315_000, 316_007),
      proposal('FAILED', 290_000, 291_007), proposal('CANCELLED_BY_EMERGENCY', 318_000, 318_500)];
    // The nodes list 8 of 40 proposals: 32 are in no list, and 1 of the 4 closed ones listed is left out here.
    const { shown, notShownCount } = orderUpgradeProposals([...closed, active, NORMAL_V2, locked, EMERGENCY_V2], 32);
    expect(shown.map((item) => `${item.status}@${item.firstSignalHeight}`)).toEqual([
      'SIGNALING@332174', 'SIGNALING@332161', 'LOCKED_IN@320000', 'ACTIVE@300000',
      'CANCELLED_BY_EMERGENCY@318000', 'CANCELLED_BY_LOCK@315000', 'FAILED@310000',
    ]);
    expect(shown[0].channel).toBe('emergency');
    expect(CLOSED_PROPOSALS_SHOWN).toBe(3);
    expect(notShownCount).toBe(33);
  });

  it('counts the closed ones it leaves out when the nodes disagree on the total', () => {
    const closed = [1, 2, 3, 4, 5].map((index) => proposal('FAILED', index * 2_000, index * 2_000 + 1_007));
    expect(orderUpgradeProposals(closed, 0).notShownCount).toBe(2);
    expect(orderUpgradeProposals([], 0)).toEqual({ shown: [], notShownCount: 0 });
  });
});

describe('a proposal at the edge of the ranges consensus accepts (B1)', () => {
  it('shows a proposal for V = 0, and one whose H lies past any date, without an invalid date', () => {
    const t = translator('en');
    const context = { height: HEIGHT, now: NOW, locale: 'en' as const, t, apiUrlsByStake,
      guardianEndHeight: SIGNET_GUARDIAN_END };
    const zero = upgradeProposalCells({ ...NORMAL_V2, V: 0, id: `normal:0:334319:${RULE_HASH}:332161` }, context);
    expect(zero.title).toContain('0');
    const far = upgradeProposalCells({ ...NORMAL_V2, H: 0xffff_ffff }, context);
    expect(far.activation).not.toContain('Invalid Date');
    expect(far.activation).toContain('#4,294,967,295');
    const farther = upgradeProposalCells({ ...NORMAL_V2, H: 0xffff_ffff },
      { ...context, now: new Date(8.6e15) });
    expect(farther.activation).not.toContain('Invalid Date');
    expect(farther.activation).toContain('—');
  });
});

describe('one upgrade proposal in words', () => {
  it('shows the signalling normal proposal with its window, signals and approximate activation date', async () => {
    await loadLocale('zh-CN');
    expect(upgradeProposalCells(NORMAL_V2, { height: HEIGHT, now: NOW, locale: 'zh-CN', t: translator('zh-CN'),
      apiUrlsByStake, guardianEndHeight: null })).toEqual({
      title: '规则 v2 · 普通',
      status: '信号中',
      explanation: '质押节点正在发出支持信号。信号期结束时统计投票，决定是否锁定。',
      proposer: { stakeId: NODE_1_STAKE, apiUrl: 'https://198.51.100.1:8443' },
      window: '区块 #332,161 – #333,168，还剩 995 个区块（约 7 天）',
      votes: '目前 1 个质押节点发出支持信号',
      activation: '区块 #334,319，约 2026年12月8日（约 15 天后）',
      ruleHash: 'ab340f28…9a851bda',
      notImplemented: null,
    });
    expect(upgradeProposalCells(EMERGENCY_V2, { height: HEIGHT, now: NOW, locale: 'en', t: translator('en'),
      apiUrlsByStake: new Map(), guardianEndHeight: null })).toMatchObject({
      title: 'Rules v2 · emergency',
      proposer: { stakeId: NODE_1_STAKE, apiUrl: null },
      window: 'Blocks #332,174 – #332,317, blocks left: 144 (about 24 hours)',
      activation: 'Block #332,462, around Nov 25, 2026 (in about 2 days)',
    });
  });

  it('says a cancelled proposal will never take effect, and shows a closed one\'s votes', async () => {
    await loadLocale('zh-CN');
    const t = translator('zh-CN');
    const context = { height: 332_400, now: NOW, locale: 'zh-CN' as const, t, apiUrlsByStake, guardianEndHeight: null };
    const cancelled = { ...NORMAL_V2, status: 'CANCELLED_BY_EMERGENCY' as const, closedHeight: 332_317,
      signalCount: 0 };
    expect(upgradeProposalCells(cancelled, context)).toMatchObject({
      status: '已取消（紧急提案优先）',
      explanation: '一个紧急提案锁定了，这个普通提案随之取消，不会生效。',
      window: '区块 #332,161 – #333,168，在区块 #332,317 结束',
      votes: null,
      activation: '原定区块 #334,319（不会生效）',
    });
    const locked = { ...EMERGENCY_V2, status: 'LOCKED_IN' as const, closedHeight: 332_317, signalCount: 0,
      voteCount: 2, requiredVotes: 2, implementedNodeCount: 0 };
    expect(upgradeProposalCells(locked, context)).toMatchObject({
      explanation: '已获得足够支持，将从区块 #332,462 起生效。',
      // Locked in means it had enough: the votes alone, no "needed" figure.
      votes: '2 票',
      notImplemented: '本站连接的节点软件还没有实现这套规则，节点需要在生效前升级。',
    });
    // B2: counted per node while the nodes upgrade.
    expect(upgradeProposalCells({ ...locked, implementedNodeCount: 1 }, context).notImplemented)
      .toBe('参与比对的 2 个节点中，有 1 个的软件已实现这套规则，其余节点需要在生效前升级。');
    expect(upgradeProposalCells({ ...locked, status: 'ACTIVE' }, { ...context, height: 332_461 }).activation)
      .toBe('区块 #332,462（已到达）');
  });

  it('names the anchor node, not a stake threshold, for proposals decided in the guardian period', async () => {
    await loadLocale('zh-CN');
    const t = translator('zh-CN');
    const guardian = { height: 332_317, now: NOW, locale: 'zh-CN' as const, t, apiUrlsByStake,
      guardianEndHeight: SIGNET_GUARDIAN_END };
    // Signet, block 332,317: node 1, the anchor, locked the emergency proposal in alone; 2 is 75% of the 2 stakes.
    const locked = { ...EMERGENCY_V2, status: 'LOCKED_IN' as const, closedHeight: 332_317, signalCount: 0,
      voteCount: 1, requiredVotes: 2 };
    expect(upgradeProposalCells(locked, guardian).votes).toBe('1 票；守护期内由锚定节点决定');
    expect(upgradeProposalCells(NORMAL_V2, guardian).votes).toBe('目前 1 个质押节点发出支持信号；守护期内由锚定节点决定');
    const failed = { ...locked, status: 'FAILED' as const, voteCount: 0 };
    expect(upgradeProposalCells(failed, guardian).votes).toBe('0 票；守护期内由锚定节点决定');
    // Decided after the guardian period: the stake threshold applies again.
    const after = { ...guardian, guardianEndHeight: 332_316 };
    expect(upgradeProposalCells(failed, after).votes).toBe('0 票，需要 2 票');
    expect(upgradeProposalCells(NORMAL_V2, after).votes).toBe('目前 1 个质押节点发出支持信号');
    expect(upgradeProposalCells({ ...locked, voteCount: 2 }, after).votes).toBe('2 票');
  });

  it('explains signalling, lock-in and activation with the network\'s own numbers', async () => {
    await loadLocale('zh-CN');
    const signet = upgradeHelpParagraphs('signet', 'zh-CN', translator('zh-CN'));
    expect(signet).toHaveLength(4);
    expect(signet[0]).toContain('普通提案的信号期是 1,008 个区块（约一周），紧急提案是 144 个区块（约一天）');
    expect(signet[1]).toContain('普通提案需要 90% 的有效质押，紧急提案需要 75%，并且至少有 10 个有效节点');
    expect(signet[2]).toBe('网络早期的守护期内，提案是否锁定只看锚定节点的信号，其他投票会记录，但不计入。');
    expect(signet[3]).toContain('H 之前的 12 个区块暂停挂单、购买和转账');
    // Regtest has no guardian period.
    expect(upgradeHelpParagraphs('regtest', 'en', translator('en'))).toHaveLength(3);
  });
});

// Text of the section's own elements; the proposal cards are counted, not rendered (they hold a stateful button).
function sectionTexts(node: unknown, texts: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((child) => sectionTexts(child, texts));
  else if (typeof node === 'string') texts.push(node);
  else if (node !== null && typeof node === 'object') {
    const vnode = node as VNode<{ children?: unknown }>;
    if (typeof vnode.type === 'function') texts.push(`<card ${String(vnode.key)}>`);
    else sectionTexts(vnode.props.children, texts);
  }
  return texts;
}

describe('the upgrade proposals section of the status page', () => {
  const upgrade = (proposals: ApiUpgradeStatus['proposals']): ApiUpgradeStatus =>
    ({ height: HEIGHT, proposals, guardianEndHeight: null });
  const render = (proposals: ApiUpgradeStatus['proposals']) => sectionTexts(StatusUpgradeSection({
    upgrade: upgrade(proposals), directory: null, locale: 'en', t: translator('en') }));

  it('says so in one quiet line when there is no proposal', () => {
    const texts = render({ proposals: [], proposalCount: 0, listedCount: 0, comparedNodeCount: 2, agreeingNodeCount: 2, malformedNodeCount: 0,
      disagreement: false });
    expect(texts.slice(0, 2)).toEqual(['Upgrade proposals', 'No rule upgrade has been proposed.']);
    expect(texts.some((text) => text.startsWith('<card'))).toBe(false);
  });

  it('flags nodes that disagree and lists only what they agree on', () => {
    const texts = render({ proposals: [NORMAL_V2], proposalCount: null, listedCount: null, comparedNodeCount: 2, agreeingNodeCount: 2, malformedNodeCount: 0,
      disagreement: true });
    expect(texts).toContain('The nodes compared (2) do not report quite the same proposals, perhaps because one has '
      + 'just seen a new block. Only what at least two thirds of them agree on is shown.');
    expect(texts.filter((text) => text.startsWith('<card'))).toEqual([`<card ${NORMAL_V2.id}>`]);
    // Nothing in common: no card, and never "no proposal".
    const none = render({ proposals: [], proposalCount: null, listedCount: null, comparedNodeCount: 2, agreeingNodeCount: 2,
      malformedNodeCount: 0,
      disagreement: true });
    expect(none).not.toContain('No rule upgrade has been proposed.');
    expect(none.some((text) => text.startsWith('<card'))).toBe(false);
  });

  // B7 (Fable review 2026-11-25): a proposal the nodes disagree on is hidden, but it is not an earlier proposal; the
  // disagreement note covers it. Only what no list holds and the closed ones left out here are counted.
  it('does not count a proposal hidden over a disagreement as an earlier one', () => {
    const agreedList = { proposals: [], proposalCount: 1, listedCount: 1, comparedNodeCount: 2, agreeingNodeCount: 2,
      malformedNodeCount: 0, disagreement: true };
    expect(render(agreedList).some((text) => text.includes('not listed'))).toBe(false);
    expect(render({ ...agreedList, proposalCount: 40, listedCount: 32 }))
      .toContain(getMessage('en', 'statusPage.upgrades.notShown').replace('{count}', '8'));
  });

  it('says when a node\'s list did not pass the checks', () => {
    expect(render({ proposals: [], proposalCount: null, listedCount: null, comparedNodeCount: 2, agreeingNodeCount: 2,
      malformedNodeCount: 1, disagreement: true })).toContain(
      'Proposal lists that do not pass the checks, left out: 1.');
  });

  it('says when only some of the agreeing nodes send a list', () => {
    expect(render({ proposals: [NORMAL_V2], proposalCount: 1, listedCount: 1, comparedNodeCount: 1, agreeingNodeCount: 2, malformedNodeCount: 0,
      disagreement: false })).toContain('Proposal lists come from 1 of the 2 agreeing nodes. The others run older '
      + 'node software that sends none.');
  });

  it('says when the nodes send no list or the read failed, and shows nothing before the first read', () => {
    expect(render(null)).toContain('The connected nodes do not report upgrade proposals.');
    expect(sectionTexts(StatusUpgradeSection({ upgrade: null, directory: null, locale: 'en', t: translator('en') })))
      .toContain('The connected nodes do not report upgrade proposals.');
    expect(StatusUpgradeSection({ upgrade: undefined, directory: null, locale: 'en', t: translator('en') }))
      .toBeNull();
  });
});
