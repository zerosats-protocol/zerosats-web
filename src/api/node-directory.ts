// Node list for the status page: the staked nodes the chain lists at GET /nodes, plus the observer
// nodes this site is configured with (VITE_ZSAT_NODE_URLS) that are not staked. An observer elsewhere on the network
// is invisible on chain, so the observer count only covers the nodes this site knows.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { DigestsView, NodeEndpoint, StatusView } from './node-client';
import { findAgreedRoot } from './node-pool';
import { usableNodeUrl } from './node-discovery';
import { normalizeNodeUrl } from './node-url';
import { checkNodeStatus } from '../node/protocol-check';
import { excludeOutdatedNodes, type UpgradeAwareNode } from './node-upgrade';

// Each refresh asks at most this many nodes directly; the rest are listed as not checked.
export const MAX_PROBED_NODES = 20;

export type NodeRole = 'staked' | 'observer';
// incompatible: the node answered, but for another network or protocol version. not_connected: this site does not
// connect to the node (it is outside the site's CSP connect-src), so nothing is known about it from here.
// outdated: the node runs older rules than the network, so the wallet does not use it (excludeOutdatedNodes).
// not_current: it lacks a locked rule upgrade (UPGRADE_REQUIRED); it is still compared, and trading waits on it.
export type NodeReachability = 'online' | 'offline' | 'incompatible' | 'unchecked' | 'not_connected' | 'outdated'
  | 'not_current';
// The wallet's two-thirds rule (findAgreedRoot) decides the agreed root; no_agreed_root means no root has it.
export type NodeRootAgreement = 'agrees' | 'differs' | 'no_agreed_root' | 'unknown';

export interface NodeDirectoryEntry {
  // Normalized when the URL parses, so a staked node and the same configured node are one row.
  apiUrl: string;
  // Null when the listed URL may not be used on this network (for example plain HTTP outside regtest).
  probeUrl: string | null;
  role: NodeRole;
  stakeId: string | null;
  lastDigestHeight: number | null;
}

export interface NodeDirectoryRow extends NodeDirectoryEntry {
  reachability: NodeReachability;
  height: number | null;
  // The highest rule version the node's software implements (/status.upgrade.runningVersion); 1 for a node built
  // before rule version 2, which has no upgrade field; null when the node was not read.
  runningVersion: number | null;
  rootAgreement: NodeRootAgreement;
}

export interface NodeDirectory {
  rows: NodeDirectoryRow[];
  stakedNodeCount: number;
  observerNodeCount: number;
  // False when no configured node could list the staked nodes: the staked rows are then missing, not zero.
  stakedListAvailable: boolean;
  // The height whose state roots were compared: the lowest nonnegative height among the nodes that answered.
  comparedAtHeight: number | null;
}

export interface NodeProbeClient {
  status(): Promise<StatusView>;
  digests(height: number): Promise<DigestsView>;
}

export interface NodeListSource {
  nodes(): Promise<NodeEndpoint[]>;
}

type ProbedStatus = {
  reachability: NodeReachability; height: number | null; runningVersion: number | null;
  // What the OUTDATED check needs, for a compatible node.
  rules?: Omit<UpgradeAwareNode, 'url'>;
};

const UNCHECKED: ProbedStatus = { reachability: 'unchecked', height: null, runningVersion: null };
const NOT_CONNECTED: ProbedStatus = { reachability: 'not_connected', height: null, runningVersion: null };

function displayUrl(url: string): string {
  try {
    return normalizeNodeUrl(url);
  } catch {
    // Shown as listed: such a URL is never probed (usableNodeUrl rejects it too).
    return url;
  }
}

// Staked nodes first, in the order the chain lists them (one row per stake), then the configured observer nodes.
export function listNodeDirectoryEntries(
  stakedLists: readonly (readonly NodeEndpoint[])[],
  configuredUrls: readonly string[],
  network: ZsatNetwork,
): NodeDirectoryEntry[] {
  const stakedById = new Map<string, NodeDirectoryEntry>();
  for (const endpoint of stakedLists.flat()) {
    const known = stakedById.get(endpoint.stakeId);
    // Two nodes may list the same stake at different heights; the later DIGEST is the newer API URL.
    if (known && (known.lastDigestHeight ?? -1) >= endpoint.lastDigestHeight) continue;
    stakedById.set(endpoint.stakeId, {
      apiUrl: displayUrl(endpoint.apiUrl),
      probeUrl: usableNodeUrl(endpoint.apiUrl, network),
      role: 'staked',
      stakeId: endpoint.stakeId,
      lastDigestHeight: endpoint.lastDigestHeight,
    });
  }
  const staked = [...stakedById.values()];
  const listedUrls = new Set(staked.map((entry) => entry.apiUrl));
  const observers: NodeDirectoryEntry[] = [];
  for (const configuredUrl of configuredUrls) {
    const url = displayUrl(configuredUrl);
    if (listedUrls.has(url)) continue;
    listedUrls.add(url);
    observers.push({
      apiUrl: url,
      probeUrl: usableNodeUrl(configuredUrl, network),
      role: 'observer',
      stakeId: null,
      lastDigestHeight: null,
    });
  }
  return [...staked, ...observers];
}

export async function probeNodeDirectory(options: {
  sources: readonly NodeListSource[];
  configuredUrls: readonly string[];
  // The nodes this site may connect to (its CSP connect-src): any other node is listed but never asked, since the
  // browser would block the request and the node would look offline when it is not.
  connectableUrls: readonly string[];
  network: ZsatNetwork;
  createClient: (url: string) => NodeProbeClient;
}): Promise<NodeDirectory> {
  const stakedLists = await Promise.all(options.sources.map(async (source) => {
    try {
      return await source.nodes();
    } catch {
      // Reported through stakedListAvailable when no source answers; the node's own probe shows it offline.
      return null;
    }
  }));
  const answeredLists = stakedLists.filter((list) => list !== null);
  const entries = listNodeDirectoryEntries(answeredLists, options.configuredUrls, options.network);
  const connectable = new Set(options.connectableUrls.map(displayUrl));
  const isNotConnected = (entry: NodeDirectoryEntry) => entry.probeUrl !== null && !connectable.has(entry.probeUrl);
  // One probe and one vote per node: several stakes behind one API address are one machine.
  const probeUrls = [...new Set(entries.filter((entry) => !isNotConnected(entry)).map((entry) => entry.probeUrl)
    .filter((url) => url !== null))].slice(0, MAX_PROBED_NODES);
  const clients = new Map(probeUrls.map((url) => [url, options.createClient(url)]));
  const statuses = markOutdated(new Map(await Promise.all([...clients].map(async ([url, client]) =>
    [url, await probeStatus(client, options.network)] as const))));
  const comparedAtHeight = lowestComparableHeight([...statuses.values()]);
  const roots = comparedAtHeight === null
    ? new Map<string, string>()
    : await readRootsAt(clients, statuses, comparedAtHeight);
  const agreedRoot = findAgreedRoot([...roots.values()]);
  const rows = entries.map((entry): NodeDirectoryRow => {
    if (isNotConnected(entry)) return { ...entry, ...NOT_CONNECTED, rootAgreement: 'unknown' };
    const status = entry.probeUrl === null ? UNCHECKED : statuses.get(entry.probeUrl) ?? UNCHECKED;
    const root = entry.probeUrl === null ? undefined : roots.get(entry.probeUrl);
    const { reachability, height, runningVersion } = status;
    return { ...entry, reachability, height, runningVersion, rootAgreement: rootAgreementOf(root, agreedRoot) };
  });
  return {
    rows,
    stakedNodeCount: entries.filter((entry) => entry.role === 'staked').length,
    observerNodeCount: entries.filter((entry) => entry.role === 'observer').length,
    stakedListAvailable: options.sources.length === 0 || answeredLists.length > 0,
    comparedAtHeight,
  };
}

// A node at height -1 has not read the first block yet: it has no root to compare and is left out.
function lowestComparableHeight(statuses: readonly ProbedStatus[]): number | null {
  const heights = statuses
    .filter((status) => isCompared(status) && status.height !== null && status.height >= 0)
    .map((status) => status.height as number);
  return heights.length === 0 ? null : Math.min(...heights);
}

async function probeStatus(client: NodeProbeClient, network: ZsatNetwork): Promise<ProbedStatus> {
  let status: StatusView;
  try {
    status = await client.status();
  } catch {
    return { reachability: 'offline', height: null, runningVersion: null };
  }
  const runningVersion = status.upgrade?.runningVersion ?? 1;
  try {
    if (!checkNodeStatus(status, network).ok) {
      return { reachability: 'incompatible', height: status.height, runningVersion };
    }
  } catch {
    // checkNodeStatus throws on a status it cannot read at all: that node is not compatible either.
    return { reachability: 'incompatible', height: status.height, runningVersion };
  }
  const rules = { ruleVersion: status.ruleVersion, upgrade: status.upgrade ?? null };
  const reachability = status.upgrade?.status === 'UPGRADE_REQUIRED' ? 'not_current' : 'online';
  return { reachability, height: status.height, runningVersion, rules };
}

// The nodes whose roots the panel compares: those the wallet would compare too.
function isCompared(status: ProbedStatus): boolean {
  return status.reachability === 'online' || status.reachability === 'not_current';
}

// The wallet's own OUTDATED check (excludeOutdatedNodes) over the nodes that answered: a node it leaves out is shown
// as outdated, or as incompatible for a rule version this page cannot build for, and its root is not compared.
function markOutdated(statuses: Map<string, ProbedStatus>): Map<string, ProbedStatus> {
  const answered = [...statuses].flatMap(([url, status]) => status.rules ? [{ url, ...status.rules }] : []);
  for (const { node, code } of excludeOutdatedNodes(answered).excluded) {
    const status = statuses.get(node.url) as ProbedStatus;
    statuses.set(node.url, { ...status, reachability: code === 'NODE_OUTDATED' ? 'outdated' : 'incompatible' });
  }
  return statuses;
}

// Roots at the compared height by probe URL. A node below that height, or without a root there, is not in the vote.
async function readRootsAt(
  clients: ReadonlyMap<string, NodeProbeClient>,
  statuses: ReadonlyMap<string, ProbedStatus>,
  height: number,
): Promise<Map<string, string>> {
  const online = [...clients].filter(([url]) => {
    const status = statuses.get(url);
    return status !== undefined && isCompared(status) && status.height !== null && status.height >= height;
  });
  const answers = await Promise.all(online.map(async ([url, client]) => {
    try {
      return [url, (await client.digests(height)).localRoot] as const;
    } catch {
      return null;
    }
  }));
  const roots = new Map<string, string>();
  for (const answer of answers) {
    if (answer !== null && answer[1] !== null) roots.set(answer[0], answer[1]);
  }
  return roots;
}

function rootAgreementOf(root: string | undefined, agreedRoot: string | null | undefined): NodeRootAgreement {
  if (root === undefined) return 'unknown';
  if (agreedRoot === undefined) return 'no_agreed_root';
  return root === agreedRoot ? 'agrees' : 'differs';
}
