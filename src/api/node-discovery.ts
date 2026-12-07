// Node discovery: every staked node writes its API URL into its DIGEST, and nodes list them at
// GET /nodes. The wallet asks the configured bootstrap nodes, keeps the URLs it may use and connect to, and talks to a
// random sample of DISCOVERY_SAMPLE_SIZE; the node pool's two-thirds root rule then decides which of them it trusts.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { NodeEndpoint } from './node-client';
import { normalizeNodeUrl } from './node-url';
import { shuffledOrder } from './node-pool';

export const DISCOVERY_SAMPLE_SIZE = 3;

type DiscoverySource = { url: string; nodes(): Promise<NodeEndpoint[]> };

// Outside regtest a node's API must be HTTPS: a plain-HTTP URL would let anyone on the path change its answers.
export function usableNodeUrl(apiUrl: string, network: ZsatNetwork): string | null {
  let url: string;
  try {
    url = normalizeNodeUrl(apiUrl);
  } catch {
    return null;
  }
  if (network !== 'regtest' && !url.startsWith('https://')) return null;
  return url;
}

export async function discoverNodeUrls(options: {
  bootstrap: readonly DiscoverySource[];
  // The nodes this site may connect to (its CSP connect-src). A listed node outside it is left out: the browser blocks
  // the request, and the pool would report a node that is up as offline.
  connectableUrls: readonly string[];
  network: ZsatNetwork;
  order?: (count: number) => number[];
}): Promise<string[]> {
  const order = options.order ?? shuffledOrder;
  const lists = await Promise.all(options.bootstrap.map(async (source) => {
    try {
      return await source.nodes();
    } catch {
      return [];
    }
  }));
  const connectable = new Set(options.connectableUrls.map((url) => usableNodeUrl(url, options.network)));
  const discovered = new Set<string>();
  for (const endpoint of lists.flat()) {
    const url = usableNodeUrl(endpoint.apiUrl, options.network);
    if (url && connectable.has(url)) discovered.add(url);
  }
  // Nothing discovered (no /nodes yet, or no usable URL this site may reach): keep the configured nodes.
  if (discovered.size === 0) return options.bootstrap.map((source) => source.url);
  const urls = [...discovered];
  return order(urls.length).slice(0, DISCOVERY_SAMPLE_SIZE).map((index) => urls[index]);
}
