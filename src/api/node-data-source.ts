import { DATA_SOURCE, NODE_URLS } from '../build-mode';
import { ACTIVE_NETWORK } from '../node/network';
import { NodeApiClient, NodeApiError, NodeWaitingForStartError } from './node-client';
import { createNodePool, type CheckOptions, type NodePoolWarning } from './node-pool';
import { discoverNodeUrls } from './node-discovery';
import type { CheckedNode } from './node-pool';

export const isNodeDataSource = DATA_SOURCE === 'nodes';
const bootstrapClients = NODE_URLS.map((url) => new NodeApiClient(url));
let nodeClients = bootstrapClients;
let nodePool = createNodePool(NODE_URLS, { network: ACTIVE_NETWORK, clients: nodeClients });
let discovery: Promise<void> | null = null;

// The configured nodes bootstrap: the pool is a random sample of the nodes the chain lists (GET /nodes, from the API
// URLs in their DIGESTs) that this site may connect to, or the configured nodes while none is listed. The deployed CSP
// connect-src lists exactly the configured nodes, so a listed node outside them never enters the pool.
// Discovery runs alongside the first checks, which use the configured nodes until it answers. Waiting for it put one
// round trip to the slowest node in front of each page's first data (a live trace, 2026-11-25). Those checks apply
// the same two-thirds root rule, as the pool does when no node is listed.
function startDiscovery(): void {
  discovery ??= discoverNodeUrls({
    bootstrap: bootstrapClients, connectableUrls: NODE_URLS, network: ACTIVE_NETWORK,
  }).then((urls) => {
    nodeClients = urls.map((url) => bootstrapClients.find((client) => client.url === url) ?? new NodeApiClient(url));
    nodePool = createNodePool(urls, { network: ACTIVE_NETWORK, clients: nodeClients });
  });
}

// What the status page shows (C4, Fable review 2026-11-25): the warnings of the last full check and of the last
// display check, together. Each kind keeps its own, so a display check that finishes later cannot hide what a full
// check found (a NODE_DISAGREEMENT behind a NODE_SLOW), and they live here, so discovery replacing the pool keeps them.
const warningsByKind: Record<CheckKind, readonly NodePoolWarning[]> = { full: [], display: [] };

export function getNodeWarnings(): NodePoolWarning[] {
  const seen = new Set<string>();
  return [...warningsByKind.full, ...warningsByKind.display].filter((warning) => {
    const key = `${warning.url} ${warning.code} ${warning.field ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// A full check that found the nodes disagreeing ends the reuse of an earlier display check, which may have compared
// only the node on the other side, and display checks wait for every node (no SLOW_NODE_GRACE_MS) until the nodes are
// seen agreeing again (N2, Fable re-review 2026-11-25): by a later full check, or by a waiting display check that
// compared every configured node and began after the last full check ended (endDisagreement, L2).
let fullCheckSawDisagreement = false;
// How many full checks have recorded their result: a check started before the latest one ended cannot clear what that
// one found (round 4 of the Fable review, 2026-11-25).
let fullChecksRecorded = 0;
function recordWarnings(kind: CheckKind, warnings: readonly NodePoolWarning[]): void {
  warningsByKind[kind] = [...warnings];
  if (kind !== 'full') return;
  fullChecksRecorded += 1;
  fullCheckSawDisagreement = warnings.some((warning) => ['NODE_DISAGREEMENT', 'DIGEST_MISMATCH']
    .includes(warning.code));
  if (fullCheckSawDisagreement) displayAgreement = null;
}

// A check that waited for every node and found all configured nodes agreeing ends the waiting, and clears what the
// last full check left: without a wallet or the status page open, no full check may run to do it, and every display
// check would keep waiting for the slow node (L2, Fable review round 3, 2026-11-25).
function endDisagreement(fullChecksAtStart: number): void {
  if (!fullCheckSawDisagreement || fullChecksAtStart !== fullChecksRecorded) return;
  fullCheckSawDisagreement = false;
  warningsByKind.full = [];
}

// One configured node is accepted (nothing can disagree with it), but its data is never cross-checked.
export function isSingleNodeSetup(): boolean {
  return nodePool.clients.length === 1;
}

// configuredCount: the nodes the check asked (configuredUrls). A display check may compare fewer (one it stopped
// waiting for); the pages say so (DisplayNodeCoverage).
interface Agreement {
  nodes: CheckedNode[]; writesPaused: boolean; answeredCount: number; configuredCount: number; answerOrder: string[];
  configuredUrls: string[];
}
type CheckKind = 'full' | 'display';
const agreementChecks: Record<CheckKind, Promise<Agreement> | null> = { full: null, display: null };

// Reads for display only (readNodeView, the market lots and seller signatures, the status page) do not wait for the
// slowest node (2026-11-25: a page showed 16 s of "Connecting to nodes…" while one node took 2 to 3.5 s a request).
// - A node still silent SLOW_NODE_GRACE_MS after the first one answered is left out of that check and shown as
//   NODE_SLOW. It is asked again in the next check, and its requests keep running meanwhile.
// - The read goes to the agreeing node that answered first.
// - A display agreement is reused for DISPLAY_AGREEMENT_REUSE_MS. The snapshot refresh (every 15 s) checks afresh, and
//   the page's reads that follow it use that check.
// Building a transaction never uses this. getAgreeingNodesForWallet and getNodeClient run the full check, which waits
// for every node and applies the two-thirds root and tradeable rules to all of them.
const SLOW_NODE_GRACE_MS = 1_000;
const DISPLAY_AGREEMENT_REUSE_MS = 10_000;
let displayAgreement: { agreement: Agreement; checkedAtMs: number } | null = null;

// How many nodes the latest full check found agreeing (0 when it failed) and when it ended. A spend that a two-node
// build holds back with fewer than two is refused from it at once, before any proof (second-node-rule.ts).
let lastFullCheck: { agreeing: number; endedAtMs: number; nodes: readonly CheckedNode[] } | null = null;

export function recentFullCheckAgreeing(maxAgeMs: number): number | undefined {
  return lastFullCheck !== null && Date.now() - lastFullCheck.endedAtMs < maxAgeMs ? lastFullCheck.agreeing : undefined;
}

// One check of each kind at a time: callers arriving while one runs share its answer instead of starting their own
// /status, /params and /digests round on every node.
function getAgreeingNodes(kind: CheckKind = 'full'): Promise<Agreement> {
  const reused = kind === 'display' ? recentDisplayAgreement() : null;
  if (reused) return Promise.resolve(reused);
  agreementChecks[kind] ??= checkAgreement(kind)
    .then((agreement) => {
      if (kind === 'display') displayAgreement = { agreement, checkedAtMs: Date.now() };
      else lastFullCheck = { agreeing: agreement.nodes.length, endedAtMs: Date.now(), nodes: agreement.nodes };
      return agreement;
    }, (error: unknown) => {
      if (kind === 'full') lastFullCheck = { agreeing: 0, endedAtMs: Date.now(), nodes: [] };
      throw error;
    })
    .finally(() => {
      agreementChecks[kind] = null;
    });
  return agreementChecks[kind];
}

function recentDisplayAgreement(): Agreement | null {
  if (displayAgreement === null || Date.now() - displayAgreement.checkedAtMs >= DISPLAY_AGREEMENT_REUSE_MS) return null;
  return displayAgreement.agreement;
}

async function checkAgreement(kind: CheckKind): Promise<Agreement> {
  const options: CheckOptions = kind === 'display' && !fullCheckSawDisagreement ? { graceMs: SLOW_NODE_GRACE_MS } : {};
  startDiscovery();
  const fullChecksAtStart = fullChecksRecorded;
  // The pool this check started with, even if discovery replaces it meanwhile.
  const pool = nodePool;
  const checked = await pool.checkEachNode(options);
  if (checked.nodes.length === 0) {
    recordWarnings(kind, checked.warnings);
    // No configured node answered at all: discover afresh on the next attempt.
    if (bootstrapClients.every((client) => client.isOffline)) discovery = null;
    throw noAgreeingNodeError(checked.warnings);
  }
  const comparison = await pool.compareDigests(checked.nodes, options);
  recordWarnings(kind, [...checked.warnings, ...comparison.warnings]);
  if (options.graceMs === undefined && comparison.acceptedNodes.length === pool.clients.length) {
    endDisagreement(fullChecksAtStart);
  }
  // The nodes answered but no root has two thirds of them behind it: they disagree, which is not being offline (M13),
  // or some have no root yet and are still syncing (L-3).
  if (comparison.acceptedNodes.length === 0) {
    if (comparison.warnings.some((warning) => warning.url === '' && warning.code === 'NODE_SYNCING')) {
      throw new NodeApiError('NODE_SYNCING', 'a node has no root yet');
    }
    throw new NodeApiError('NODE_DISAGREEMENT', 'no nodes agree on the chain digest');
  }
  return { nodes: comparison.acceptedNodes, writesPaused: comparison.writesPaused,
    answeredCount: checked.answeredCount, configuredCount: pool.clients.length, answerOrder: checked.answerOrder,
    configuredUrls: pool.clients.map((client) => client.url) };
}

function noAgreeingNodeError(warnings: readonly NodePoolWarning[]): Error {
  const waiting = warnings.filter((warning) => warning.code === 'NODE_WAITING_FOR_START');
  if (warnings.length > 0 && waiting.length === warnings.length) {
    // Every node is caught up with Bitcoin and only waits for the mint start: not a syncing state.
    return new NodeWaitingForStartError(Math.max(...waiting.map((warning) => warning.tipHeight ?? 0)), waiting.length);
  }
  const syncingCodes = ['NODE_SYNCING', 'NODE_WAITING_FOR_START'];
  if (warnings.length > 0 && warnings.every((warning) => syncingCodes.includes(warning.code))) {
    return new NodeApiError('NODE_SYNCING', 'all configured nodes are syncing with Bitcoin');
  }
  return new NodeApiError('OFFLINE', 'no protocol-compatible nodes are available');
}

async function getTrustedNode(): Promise<CheckedNode> {
  const { nodes: [selected] } = await getAgreeingNodes();
  return selected;
}

// A read for display, from the agreeing node that answered first (see SLOW_NODE_GRACE_MS above).
export async function readNodeView<T>(reader: (client: NodeApiClient) => Promise<T>): Promise<T> {
  const { nodes: [node] } = await getAgreeingNodes('display');
  return reader(node.client);
}

// The agreeing nodes for reads a page only shows (the market lots, the seller signatures a lot can be bought with, the
// status page), in the order they answered. Never for building or signing a transaction.
export async function getAgreeingNodesForDisplay(): Promise<{ nodes: CheckedNode[]; configuredCount: number }> {
  const { nodes, configuredCount } = await getAgreeingNodes('display');
  return { nodes, configuredCount };
}

// The nodes whose fee rates a page shows: those agreeing now, and those of the last full check, which a transaction
// will ask too (a slow one is left out of a display check).
export async function getFeeRateNodes(): Promise<NodeApiClient[]> {
  const { nodes } = await getAgreeingNodes('display');
  const slower = (lastFullCheck?.nodes ?? []).filter((node) => !nodes.some((shown) => shown.url === node.url));
  return [...nodes, ...slower].map((node) => node.client);
}

// The agreeing nodes of a full check and whether the pool currently sees disagreement.
// answeredCount: how many nodes answered the last check, before any was left out over its rule version.
// fastestFirst: the same nodes, the first to answer first: a wallet scan reads every page from the first of them
// (signet 2026-11-29: a random one meant a 14-page scan over the slow node in about half of the sessions).
export async function getAgreeingNodesForWallet(): Promise<{
  nodes: CheckedNode[]; writesPaused: boolean; answeredCount: number; configuredCount: number;
  configuredUrls: string[]; fastestFirst: CheckedNode[];
}> {
  const { nodes, writesPaused, answeredCount, configuredCount, answerOrder, configuredUrls } = await getAgreeingNodes();
  const rank = (node: CheckedNode) => {
    const index = answerOrder.indexOf(node.url);
    return index < 0 ? answerOrder.length : index;
  };
  return { nodes, writesPaused, answeredCount, configuredCount, configuredUrls,
    fastestFirst: [...nodes].sort((a, b) => rank(a) - rank(b)) };
}

export async function getNodeClient(): Promise<NodeApiClient> {
  const node = await getTrustedNode();
  return node.client;
}
