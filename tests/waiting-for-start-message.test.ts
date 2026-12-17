import { describe, expect, it } from 'vitest';
import { NodeApiError, NodeWaitingForStartError } from '../src/api/node-client';
import { ESTIMATED_MINUTES_PER_BLOCK, isMintTabClosed, waitingForStartMessage } from '../src/mint/mint-start';
import { mintStartHeight } from '../src/node/network-params';
import { warningForSnapshotError } from '../src/use-network-snapshot';
import { nodeStatusMessageKey } from '../src/api/node-status-message';
import { getMessage, loadLocale, type Locale } from '../src/i18n';

describe('the line shown while a healthy node waits for the mint start', () => {
  it('names the start height, the blocks to go and the hours, with no syncing wording', () => {
    const start = mintStartHeight('signet')!;
    const [key, values] = waitingForStartMessage(start - 1 - 144, start);
    expect(key).toBe('network.nodeWaitingForStart');
    expect(values).toEqual({
      start: String(start), blocks: '144', hours: String(Math.ceil(144 * ESTIMATED_MINUTES_PER_BLOCK / 60)),
    });
    // Rounds the hours up and counts at least one block.
    expect(waitingForStartMessage(start - 2, start)[1]).toMatchObject({ blocks: '1', hours: '1' });
    expect(waitingForStartMessage(start, start)[1]).toMatchObject({ blocks: '1' });
  });

  it('falls back to the syncing line only when the start or the tip is unknown', () => {
    expect(waitingForStartMessage(null, 330_980)).toEqual(['network.nodeSyncing', {}]);
    expect(waitingForStartMessage(330_404, null)).toEqual(['network.nodeSyncing', {}]);
  });

  it('maps the waiting error, real syncing and anything else to separate page states', () => {
    expect(warningForSnapshotError(new NodeWaitingForStartError(330_404, 2)))
      .toEqual({ warning: 'NODE_WAITING_FOR_START', waiting: { tipHeight: 330_404, nodeCount: 2 } });
    expect(warningForSnapshotError(new NodeApiError('NODE_SYNCING', 'syncing')))
      .toEqual({ warning: 'NODE_SYNCING', waiting: null });
    expect(warningForSnapshotError(new NodeApiError('OFFLINE', 'down')))
      .toEqual({ warning: 'OFFLINE', waiting: null });
    // M13: nodes that answer without an agreed root disagree; they are not offline.
    expect(warningForSnapshotError(new NodeApiError('NODE_DISAGREEMENT', 'no agreed root')))
      .toEqual({ warning: 'NODE_DISAGREEMENT', waiting: null });
    expect(nodeStatusMessageKey('NODE_DISAGREEMENT')).toBe('errors.nodesDisagree');
    expect(nodeStatusMessageKey('OFFLINE')).toBe('network.offlineWarning');
    expect(nodeStatusMessageKey('NODE_WAITING_FOR_START')).toBeNull();
    expect(warningForSnapshotError(new Error('x'))).toEqual({ warning: 'OFFLINE', waiting: null });
  });

  it.each(['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as Locale[])('has the line with all three values in %s', async (locale) => {
    await loadLocale(locale);
    const text = getMessage(locale, 'network.nodeWaitingForStart');
    for (const name of ['{start}', '{blocks}', '{hours}']) expect(text).toContain(name);
  });

  it('reads in Chinese as waiting for the start, not syncing', async () => {
    await loadLocale('zh-CN');
    const [, values] = waitingForStartMessage(330_404, 330_980);
    const text = Object.entries(values).reduce((message, [name, value]) => message.replaceAll(`{${name}}`, value),
      getMessage('zh-CN', 'network.nodeWaitingForStart'));
    expect(text).toBe('节点已同步到最新区块，正在等待铸造开始：区块 330980 开始，还差 575 个区块，按每块约 10 分钟，大约 96 小时。');
  });
});

describe('the Mint tab while the node has not answered yet', () => {
  const sample = {
    // The sample snapshot of nodes mode describes a finished mint: its height is past its close height.
    stage: 'mint', height: 840_120, closeHeight: 840_000, soldShares: 840, totalShares: 2_100,
  };

  it('stays visible in nodes mode until the first node answer, so waiting for the start shows the Mint entry', () => {
    expect(isMintTabClosed({ ...sample, nodesMode: true, hasNodeData: false })).toBe(false);
  });

  it('follows the real snapshot once the node answers, with no reload: open before the close height, closed after', () => {
    const real = { ...sample, nodesMode: true, hasNodeData: true };
    expect(isMintTabClosed({ ...real, height: 330_981, closeHeight: 331_124, soldShares: 0 })).toBe(false);
    expect(isMintTabClosed({ ...real, height: 331_124, closeHeight: 331_124, soldShares: 0 })).toBe(true);
    expect(isMintTabClosed({ ...real, height: 331_000, closeHeight: 331_124, soldShares: 2_100 })).toBe(true);
  });

  it('follows the stage in the demo build', () => {
    expect(isMintTabClosed({ ...sample, nodesMode: false, hasNodeData: false })).toBe(false);
    expect(isMintTabClosed({ ...sample, stage: 'market', nodesMode: false, hasNodeData: false })).toBe(true);
  });
});
