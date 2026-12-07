import { describe, expect, it } from 'vitest';
import type { DigestsView, StatusView } from '../src/api/node-client';
import { probeNodeDirectory, type NodeProbeClient } from '../src/api/node-directory';
import type { NodeUpgradeView } from '../src/api/node-upgrade';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { getNodeRowCells } from '../src/pages/StatusNodesSection';
import recordedStatus from './fixtures/node-api-regtest/status.json';

const V2: NodeUpgradeView = {
  runningVersion: 2, status: 'CURRENT', requiredUpgrade: null, lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false,
};
const NODES = ['https://one.test', 'https://two.test', 'https://old.test'];

function translator(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
}

// Three observer nodes past H = 336,000: two run rule version 2, one is still the 4caffddd8 build (no upgrade field)
// and, having taken v1 payloads after H, reports another root.
function client(url: string, digestsAsked: string[]): NodeProbeClient {
  const old = url === 'https://old.test';
  return {
    async status() {
      return { ...recordedStatus, network: 'regtest', height: 336_010, ruleVersion: old ? 1 : 2,
        ...(old ? {} : { upgrade: V2 }) } as StatusView;
    },
    async digests(height: number) {
      digestsAsked.push(url);
      return { height, localRoot: (old ? 'b' : 'a').repeat(64), digests: [] } as DigestsView;
    },
  };
}

async function panel() {
  const digestsAsked: string[] = [];
  const directory = await probeNodeDirectory({
    sources: [], configuredUrls: NODES, connectableUrls: NODES, network: 'regtest',
    createClient: (url) => client(url, digestsAsked),
  });
  return { directory, digestsAsked };
}

describe('the node panel after a rule upgrade', () => {
  it('shows each node\'s running rule version and the one left behind as outdated, out of the root vote', async () => {
    const { directory, digestsAsked } = await panel();
    expect(directory.rows.map((row) => [row.apiUrl, row.runningVersion, row.reachability, row.rootAgreement]))
      .toEqual([
        ['https://one.test', 2, 'online', 'agrees'],
        ['https://two.test', 2, 'online', 'agrees'],
        ['https://old.test', 1, 'outdated', 'unknown'],
      ]);
    expect(digestsAsked.sort()).toEqual(['https://one.test', 'https://two.test']);
  });

  it('labels the rule version and the outdated state in English and Chinese', async () => {
    const { directory } = await panel();
    const [current, , old] = directory.rows;
    expect(getNodeRowCells(current, 'en', translator('en'))).toMatchObject({ runningVersion: 'v2',
      reachability: 'Online' });
    expect(getNodeRowCells(old, 'en', translator('en'))).toMatchObject({ runningVersion: 'v1',
      reachability: 'Outdated rules' });
    await loadLocale('zh-CN');
    expect(getNodeRowCells(old, 'zh-CN', translator('zh-CN'))).toMatchObject({ runningVersion: 'v1',
      reachability: '规则已过时' });
    expect(getMessage('zh-CN', 'statusPage.nodeList.runningVersion')).toBe('规则版本');
  });

  it('shows a node that has not installed a locked upgrade as not upgraded, and still compares its root', async () => {
    const behind: NodeUpgradeView = { ...V2, status: 'UPGRADE_REQUIRED' };
    const directory = await probeNodeDirectory({
      sources: [], configuredUrls: NODES.slice(0, 2), connectableUrls: NODES.slice(0, 2), network: 'regtest',
      createClient: (url) => ({
        status: async () => ({ ...recordedStatus, network: 'regtest', height: 336_010, ruleVersion: 2,
          upgrade: url === 'https://two.test' ? behind : V2 }) as StatusView,
        digests: async (height: number) => ({ height, localRoot: 'a'.repeat(64), digests: [] }) as DigestsView,
      }),
    });
    expect(directory.rows.map((row) => [row.reachability, row.rootAgreement]))
      .toEqual([['online', 'agrees'], ['not_current', 'agrees']]);
    await loadLocale('zh-CN');
    expect(getNodeRowCells(directory.rows[1], 'zh-CN', translator('zh-CN')).reachability).toBe('尚未升级');
    expect(getNodeRowCells(directory.rows[1], 'en', translator('en')).reachability).toBe('Not upgraded');
  });
});
