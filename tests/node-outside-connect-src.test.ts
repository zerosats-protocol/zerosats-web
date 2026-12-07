import { describe, expect, it } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import { NodeApiClient, type DigestsView, type NodeEndpoint, type StatusView } from '../src/api/node-client';
import { discoverNodeUrls } from '../src/api/node-discovery';
import { probeNodeDirectory, type NodeProbeClient } from '../src/api/node-directory';
import { createNodePool } from '../src/api/node-pool';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { getNodeRowCells } from '../src/pages/StatusNodesSection';
import recordedStatus from './fixtures/node-api-regtest/status.json';

// The live signet setup on 2026-11-21: the site's CSP connect-src allows node 1 only, and GET /nodes lists both nodes.
// The browser blocked every request to node 2, which the page showed as Offline and as "Node warning: OFFLINE.".
const NODE_1 = 'https://198.51.100.1:8443';
const NODE_2 = 'https://198.51.100.2:8443';
const NODE_2_STAKE = '7b62575e6d92d88198d3f2185350fa2ba327a507a56d24e32e96441d6fed7f34';
const LISTED: NodeEndpoint[] = [
  { stakeId: NODE_2_STAKE, apiUrl: NODE_2, lastDigestHeight: 331_882 },
  { stakeId: '7fa50975fe163c69f4624015a95a682699736764adfd12264e2a2ea81695b09c', apiUrl: NODE_1,
    lastDigestHeight: 331_878 },
];
const HEIGHT = 331_947;
const ROOT = 'bdd653ce510a03b0d3862ef376c549cf298f691baae86a1a5bbaf5124b1fbe66';

function translator(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
}

// A node 2 request fails the way a CSP block does in the browser: fetch rejects with a TypeError.
function probeClient(url: string, requested: string[]): NodeProbeClient {
  return {
    async status() {
      requested.push(`${url}/status`);
      if (url === NODE_2) throw new TypeError('Failed to fetch');
      return { ...recordedStatus, network: 'regtest', height: HEIGHT } as StatusView;
    },
    async digests(height: number) {
      requested.push(`${url}/digests/${height}`);
      if (url === NODE_2) throw new TypeError('Failed to fetch');
      return { height, localRoot: ROOT, digests: [] } as DigestsView;
    },
  };
}

async function liveDirectory() {
  const requested: string[] = [];
  const directory = await probeNodeDirectory({
    sources: [{ nodes: async () => LISTED }],
    configuredUrls: [NODE_1],
    connectableUrls: [NODE_1],
    network: 'regtest',
    createClient: (url) => probeClient(url, requested),
  });
  return { directory, requested };
}

describe('a listed node outside the site\'s CSP connect-src', () => {
  it('is never asked by the node panel and is shown as not connected, not offline', async () => {
    const { directory, requested } = await liveDirectory();
    expect(requested).toEqual([`${NODE_1}/status`, `${NODE_1}/digests/${HEIGHT}`]);
    expect(directory.rows.map((row) => [row.apiUrl, row.reachability, row.height, row.rootAgreement])).toEqual([
      [NODE_2, 'not_connected', null, 'unknown'],
      [NODE_1, 'online', HEIGHT, 'agrees'],
    ]);
    expect(directory.comparedAtHeight).toBe(HEIGHT);
    expect(directory.stakedNodeCount).toBe(2);
  });

  it('shows — for its height and state root and says this site does not connect to it, in six languages', async () => {
    const { directory } = await liveDirectory();
    const [node2] = directory.rows;
    expect(getNodeRowCells(node2, 'en', translator('en'))).toEqual({
      role: 'Staked', stakeId: '7b62575e…6fed7f34', height: '—', stateRoot: '—', lastDigest: '#331,882',
      runningVersion: '—', reachability: 'Not connected from this site',
    });
    const locales: Locale[] = ['zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];
    await Promise.all(locales.map((locale) => loadLocale(locale)));
    expect(Object.fromEntries(locales.map((locale) =>
      [locale, getNodeRowCells(node2, locale, translator(locale)).reachability]))).toEqual({
      'zh-CN': '本站未连接', 'zh-TW': '本站未連線', ja: 'このサイトからは未接続', ko: '이 사이트에서 연결 안 함',
      vi: 'Trang này không kết nối',
    });
  });

  it('stays out of the wallet\'s node pool, so the pool raises no OFFLINE warning for it', async () => {
    const urls = await discoverNodeUrls({
      bootstrap: [{ url: NODE_1, nodes: async () => LISTED }],
      connectableUrls: [NODE_1],
      network: 'signet',
      order: (count) => Array.from({ length: count }, (_value, index) => index),
    });
    expect(urls).toEqual([NODE_1]);
    const requestedOrigins = new Set<string>();
    const clients = urls.map((url) => new NodeApiClient(url, {
      fetcher: async (input) => {
        const requestUrl = new URL(String(input));
        requestedOrigins.add(requestUrl.origin);
        if (requestUrl.origin === NODE_2) throw new TypeError('Failed to fetch');
        const body = requestUrl.pathname === '/params' ? nodeParamsView()
          : { network: 'regtest', height: HEIGHT, ruleVersion: 1, stateRoot: ROOT, market: null,
            protocol: recordedStatus.protocol, stats: recordedStatus.stats, syncStoppedAtHeight: null };
        return new Response(JSON.stringify(body), { status: 200 });
      },
      retryDelaysMs: [],
    }));
    const pool = createNodePool(urls, { network: 'regtest', clients });
    const checked = await pool.checkEachNode();
    expect(checked.nodes.map((node) => node.url)).toEqual([NODE_1]);
    expect(checked.warnings).toEqual([]);
    expect([...requestedOrigins]).toEqual([NODE_1]);
  });
});
