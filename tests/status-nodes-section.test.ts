import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { mockApi } from '../src/api/mock-api';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { makeMockNodeDirectory } from '../src/api/mock-node-directory';
import type { NodeDirectory, NodeDirectoryRow } from '../src/api/node-directory';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { StatusNodesSection, getNodeRowCells, getStakedNodeSummary } from '../src/pages/StatusNodesSection';

function translator(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
}

// Visible text of a rendered tree, one entry per heading, table cell, paragraph or summary row.
const TEXT_BLOCK_TAGS = ['h2', 'th', 'td', 'p'];

function blockTexts(node: unknown, blocks: string[] = []): string[] {
  if (Array.isArray(node)) {
    node.forEach((child) => blockTexts(child, blocks));
    return blocks;
  }
  if (node === null || typeof node !== 'object') return blocks;
  const vnode = node as VNode<{ children?: unknown; class?: string }>;
  if (typeof vnode.type === 'function') {
    return blockTexts((vnode.type as (props: unknown) => unknown)(vnode.props), blocks);
  }
  if (TEXT_BLOCK_TAGS.includes(String(vnode.type)) || vnode.props.class === 'status-row') {
    blocks.push(inlineText(vnode.props.children));
    return blocks;
  }
  return blockTexts(vnode.props.children, blocks);
}

function inlineText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(inlineText).filter((text) => text !== '').join(' ');
  const vnode = node as VNode<{ children?: unknown }>;
  if (typeof vnode.type === 'function') return inlineText((vnode.type as (props: unknown) => unknown)(vnode.props));
  return inlineText(vnode.props.children);
}

const status = (stakedNodeCount: number | null, openingNodeThreshold: number | null) =>
  ({ stakedNodeCount, openingNodeThreshold }) as Parameters<typeof getStakedNodeSummary>[0];

const directoryWith = (rows: NodeDirectoryRow[], stakedNodeCount: number): NodeDirectory =>
  ({
    rows, stakedNodeCount, observerNodeCount: rows.length - stakedNodeCount, stakedListAvailable: true,
    comparedAtHeight: 288,
  });

const stakedRow: NodeDirectoryRow = {
  apiUrl: 'https://198.51.100.1:8443', probeUrl: 'https://198.51.100.1:8443', role: 'staked',
  stakeId: '0123456789abcdef'.repeat(4), lastDigestHeight: 331_776, reachability: 'online', height: 331_790,
  runningVersion: 1, rootAgreement: 'agrees',
};
const observerRow: NodeDirectoryRow = {
  apiUrl: 'https://198.51.100.2:8443', probeUrl: 'https://198.51.100.2:8443', role: 'observer', stakeId: null,
  lastDigestHeight: null, reachability: 'offline', height: null, runningVersion: null, rootAgreement: 'unknown',
};

describe('status node summary', () => {
  const t = translator('en');

  it('shows the chain stake count, what the market needs to open and how many published an API address', () => {
    expect(getStakedNodeSummary(status(3, 5), directoryWith([stakedRow], 2), 'en', t))
      .toBe('3 (market opens at 5) · 2 with a public API address');
    expect(getStakedNodeSummary(status(2, 5), directoryWith([stakedRow], 2), 'en', t)).toBe('2 (market opens at 5)');
  });

  it('never reads as fewer staked nodes than there are (board item h9: "2 / 1 staked node")', async () => {
    await loadLocale('zh-CN');
    const summary = (locale: Locale) => getStakedNodeSummary(status(2, 1), null, locale, translator(locale));
    expect([getMessage('en', 'statusPage.nodes'), summary('en')])
      .toEqual(['Valid staked nodes', '2 (market opens at 1)']);
    expect([getMessage('zh-CN', 'statusPage.nodes'), summary('zh-CN')]).toEqual(['有效质押节点', '2（开市需要 1）']);
  });

  it('falls back to the listed staked nodes and shows nothing without any count', () => {
    expect(getStakedNodeSummary(status(null, null), directoryWith([stakedRow], 1), 'en', t)).toBe('1');
    expect(getStakedNodeSummary(status(null, 10), null, 'en', t)).toBeNull();
  });
});

describe('status node rows', () => {
  it('formats a staked and an observer row in English and Chinese', async () => {
    await loadLocale('zh-CN');
    expect(getNodeRowCells(stakedRow, 'en', translator('en'))).toEqual({
      role: 'Staked', stakeId: '01234567…89abcdef', height: '#331,790', stateRoot: 'Matches',
      lastDigest: '#331,776', runningVersion: 'v1', reachability: 'Online',
    });
    expect(getNodeRowCells(observerRow, 'zh-CN', translator('zh-CN'))).toEqual({
      role: '观察', stakeId: null, height: '—', stateRoot: '未知', lastDigest: '—', runningVersion: '—',
      reachability: '离线',
    });
    expect(getNodeRowCells({ ...stakedRow, rootAgreement: 'no_agreed_root', reachability: 'unchecked' }, 'zh-CN',
      translator('zh-CN'))).toMatchObject({ stateRoot: '无公认状态根', reachability: '未检查' });
  });
});

describe('StatusNodesSection', () => {
  const t = translator('en');

  it('lists every node with its height, root agreement, last DIGEST and status', () => {
    const directory = directoryWith([stakedRow, { ...stakedRow, stakeId: 'f'.repeat(64), apiUrl: 'https://two.test',
      rootAgreement: 'differs' }, observerRow], 2);
    const texts = blockTexts(StatusNodesSection({ status: status(2, 10), directory, failed: false, locale: 'en', t }));
    expect(texts).toEqual([
      'Nodes',
      'Valid staked nodes 2 (market opens at 10)',
      'Observer nodes known to this site 1',
      'Node', 'Height', 'State root', 'Last DIGEST', 'Rules', 'Status',
      'Staked https://198.51.100.1:8443 01234567…89abcdef', '#331,790', 'Matches', '#331,776', 'v1', 'Online',
      'Staked https://two.test ffffffff…ffffffff', '#331,790', 'Differs', '#331,776', 'v1', 'Online',
      'Observer https://198.51.100.2:8443', '—', 'Unknown', '—', '—', 'Offline',
      'State roots compared at block #288. A root is agreed when at least two thirds of the nodes that answered '
        + 'report it.',
      'Observer nodes do not stake, so the chain does not list them. Only the observer nodes this site connects to '
        + 'are shown.',
    ]);
  });

  it('says when only the first 20 nodes were checked, and keeps the last list when a refresh fails', () => {
    const directory = directoryWith([stakedRow, { ...stakedRow, stakeId: 'e'.repeat(64), reachability: 'unchecked',
      height: null, rootAgreement: 'unknown' }], 2);
    const texts = blockTexts(StatusNodesSection({ status: status(2, 10), directory, failed: true, locale: 'en', t }));
    expect(texts).toContain('The node list could not be refreshed. The list below is from the last successful check.');
    expect(texts).toContain('Each refresh checks only the first 20 nodes.');
    expect(texts).toContain('Not checked');
  });

  it('shows a node this site does not connect to as not connected, with a note, never as Offline', () => {
    const directory = directoryWith([{ ...stakedRow, apiUrl: 'https://198.51.100.2:8443',
      reachability: 'not_connected', height: null, runningVersion: null, rootAgreement: 'unknown',
      lastDigestHeight: 331_882 }], 1);
    const texts = blockTexts(StatusNodesSection({ status: status(2, 10), directory, failed: false, locale: 'en', t }));
    expect(texts.slice(9, 15)).toEqual(['Staked https://198.51.100.2:8443 01234567…89abcdef', '—', '—', '#331,882',
      '—', 'Not connected from this site']);
    expect(texts).toContain('This site connects only to the nodes it is set up with. Other nodes listed on chain are '
      + 'not asked from here, so their height and state root show as —. That does not mean they are offline.');
    expect(texts).not.toContain('Offline');
  });

  it('says the staked nodes are missing when no node could list them, without an API address count', () => {
    const directory = { ...directoryWith([observerRow], 0), stakedListAvailable: false };
    const texts = blockTexts(StatusNodesSection({ status: status(2, 10), directory, failed: false, locale: 'en', t }));
    expect(texts).toContain('Valid staked nodes 2 (market opens at 10)');
    expect(texts).toContain('No connected node could list the staked nodes, so they are missing from the list below.');
  });

  it('shows a loading note before the first check', () => {
    const texts = blockTexts(StatusNodesSection({ status: status(0, 10), directory: null, failed: false,
      locale: 'en', t }));
    expect(texts).toContain('Checking nodes…');
    expect(texts).not.toContain('Node');
  });
});

describe('mock node list', () => {
  it('matches the example snapshot counts, with the last staked node offline', async () => {
    const snapshot = mockSnapshots.market;
    const directory = makeMockNodeDirectory(snapshot, false);
    expect(directory.stakedNodeCount).toBe(snapshot.stakedNodeCount);
    expect(directory.observerNodeCount).toBe(12);
    expect(directory.rows).toHaveLength((snapshot.stakedNodeCount ?? 0) + 12);
    const lastStaked = directory.rows[(snapshot.stakedNodeCount ?? 0) - 1];
    expect([lastStaked.reachability, lastStaked.height, lastStaked.rootAgreement])
      .toEqual(['offline', null, 'unknown']);
    expect(makeMockNodeDirectory(snapshot, true).rows[0].rootAgreement).toBe('differs');
    expect(await mockApi.getNodeDirectory()).toEqual(makeMockNodeDirectory(await mockApi.getSnapshot(), false));
  });
});
