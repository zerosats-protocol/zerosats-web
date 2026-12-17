import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { checkNodeStatus } from '../node/protocol-check';
import { loadResponseChecks } from './node-client-validation';
import { loadSiteModule } from './node-client-errors';
import { NodeApiClient, NodeApiError, NodeWaitingForStartError, type DigestsView } from './node-client';
import { excludeOutdatedNodes, keptOnItsOwnAnswer, type NodeUpgradeView } from './node-upgrade';
import { STILL_WAITING, settleWithGrace } from './settle-with-grace';
import { withTimeout } from '../with-timeout';
import type { NodeReadOptions } from './shared-node-gets';

export interface NodePoolWarning { url: string; code: string; field?: string; tipHeight?: number; }
// `ruleVersion`, `upgrade` and `mintStartHeight` are what the node reported in the /status read that admitted it
// (checkNodeStatus validated it); `upgrade` is null for a node built before rule version 2.
export interface CheckedNode {
  url: string; client: NodeApiClient; height: number; ruleVersion: number; upgrade: NodeUpgradeView | null;
  mintStartHeight: number | null;
}
// One check of every node, self-contained: nothing in it is shared with a check running at the same time.
// answeredCount: nodes that answered /status for this network and protocol, before any was left out over its rule
// version. When several answered and only one is compared, trading waits (payload-rule-version.ts). A node that does
// not answer at all is not counted, on purpose: with one of two nodes offline the other one is used alone, trades
// included. This is a project decision, so a site keeps working while one node restarts.
// answerOrder: the urls of the nodes that answered, first answer first (a wallet scan reads from the fastest).
export interface NodeCheck {
  nodes: CheckedNode[]; warnings: NodePoolWarning[]; answeredCount: number; answerOrder: string[];
}
// writesPaused: the nodes do not agree on the chain state; signing and broadcasting wait until it clears. A node
// left out is named in the warnings, with the reason.
export interface DigestComparison { acceptedNodes: CheckedNode[]; warnings: NodePoolWarning[]; writesPaused: boolean }
// graceMs: stop waiting for the other nodes that long after the first one answers, and report those still silent as
// NODE_SLOW. Only reads for display pass it (node-data-source.ts). A check for a transaction (and the wallet scan)
// waits FULL_CHECK_GRACE_MS instead: seventeenth review, a node that hangs without failing held every such check for
// 12.5 to 50 s, its requests' timeouts and retries. Left out, it counts as not answering (answeredCount), as an
// offline node does, so a two-node build holds spends back (second-node-rule.ts).
export interface CheckOptions { graceMs?: number }
export const FULL_CHECK_GRACE_MS = 10_000;
// How long a node whose /params says it is syncing has for its /status to say what it is doing.
export const SYNCING_STATUS_WAIT_MS = 5_000;

type NodeOutcome = { node: CheckedNode } | { warning: NodePoolWarning };
type DigestOutcome = { node: CheckedNode; digest: DigestsView } | { node: CheckedNode; warning: NodePoolWarning };

export class NodePool {
  readonly clients: NodeApiClient[];
  constructor(
    clients: NodeApiClient[],
    readonly network: ZsatNetwork,
    order: (count: number) => number[] = shuffledOrder,
  ) {
    // A fixed order would always ask the same node first; each session asks them in a random order.
    this.clients = order(clients.length).map((index) => clients[index]);
  }
  // With graceMs the nodes come in the order they answered, so a read for display goes to the fastest one. The grace
  // period starts only with a node its own answer keeps in (keptOnItsOwnAnswer): a fast node that is OUTDATED, or one
  // built before rule version 2, would otherwise cut the wait short and be left out after it (C2), or be the only node
  // compared (C3). The rules are applied to every node that answered by the time the wait ends.
  async checkEachNode(options: CheckOptions = {}): Promise<NodeCheck> {
    const answerOrder: string[] = [];
    const read = { fullCheck: options.graceMs === undefined };
    const checks = this.clients.map((client) => this.checkOneNode(client, read).then((outcome) => {
      if ('node' in outcome) answerOrder.push(client.url);
      return outcome;
    }));
    const outcomes = await settleWithGrace(checks, options.graceMs ?? FULL_CHECK_GRACE_MS,
      (outcome) => 'node' in outcome && keptOnItsOwnAnswer(outcome.node));
    const warnings: NodePoolWarning[] = [];
    const answered: CheckedNode[] = [];
    outcomes.forEach((outcome, index) => {
      if (outcome === STILL_WAITING) warnings.push({ url: this.clients[index].url, code: 'NODE_SLOW' });
      else if ('warning' in outcome) warnings.push(outcome.warning);
      else answered.push(outcome.node);
    });
    // An OUTDATED node takes no part in the agreement check, so it can neither confirm a root nor relay a trade.
    const { kept, excluded } = excludeOutdatedNodes(answered);
    for (const { node, code } of excluded) warnings.push({ url: node.url, code });
    const nodes = options.graceMs === undefined
      ? kept
      : [...kept].sort((left, right) => answerOrder.indexOf(left.url) - answerOrder.indexOf(right.url));
    return { nodes, warnings, answeredCount: answered.length, answerOrder };
  }
  async compareDigests(nodes: readonly CheckedNode[], options: CheckOptions = {}): Promise<DigestComparison> {
    const height = Math.min(...nodes.map((node) => node.height));
    const read = { fullCheck: options.graceMs === undefined };
    const reads = nodes.map((node) => this.readDigest(node, height, read));
    const outcomes = await settleWithGrace(reads, options.graceMs ?? FULL_CHECK_GRACE_MS,
      (outcome) => 'digest' in outcome);
    const warnings: NodePoolWarning[] = [];
    const results: Array<{ node: CheckedNode; digest: DigestsView }> = [];
    outcomes.forEach((outcome, index) => {
      if (outcome === STILL_WAITING) warnings.push({ url: nodes[index].url, code: 'NODE_SLOW' });
      else if ('warning' in outcome) warnings.push(outcome.warning);
      else results.push(outcome);
    });
    if (results.length === 0) throw new NodeApiError('OFFLINE', 'no protocol-compatible node returned a digest');
    const agreedRoot = findAgreedRoot(results.map(({ digest }) => digest.localRoot));
    if (agreedRoot === undefined) {
      // No root has two thirds of the nodes behind it: nothing is trusted and signing waits until they agree. When
      // the nodes that have a root all give the same one, or none has one, the rest have none yet: they are still
      // syncing, not disagreeing (Fable review 13, L-3; review 16, L-2).
      const roots = new Set(results.map(({ digest }) => digest.localRoot).filter((root) => root !== null));
      warnings.push({ url: '', code: roots.size <= 1 ? 'NODE_SYNCING' : 'NODE_DISAGREEMENT' });
      return { acceptedNodes: [], warnings, writesPaused: true };
    }
    const acceptedNodes: CheckedNode[] = [];
    for (const { node, digest } of results) {
      if (digest.localRoot === agreedRoot) acceptedNodes.push(node);
      else warnings.push({ url: node.url, code: 'DIGEST_MISMATCH' });
    }
    return { acceptedNodes, warnings, writesPaused: false };
  }
  private async checkOneNode(client: NodeApiClient, read: NodeReadOptions): Promise<NodeOutcome> {
    try {
      const statusRead = client.status(read);
      const [status, params] = await Promise.all([statusRead, paramsUnlessSyncing(client.params(read), statusRead)]);
      const statusCheck = checkNodeStatus(status, this.network);
      if (!statusCheck.ok) {
        throw new NodeApiError(statusCheck.code, `protocol mismatch: ${statusCheck.field}`, undefined,
          statusCheck.field);
      }
      // In the file that checked these answers, so normally here already. Not loaded: the node is not accepted.
      const { checkNodeParams } = await loadSiteModule(loadResponseChecks);
      const paramsCheck = checkNodeParams(params, this.network);
      if (!paramsCheck.ok) {
        throw new NodeApiError(paramsCheck.code, `protocol mismatch: ${paramsCheck.field}`, undefined,
          paramsCheck.field);
      }
      return { node: {
        url: client.url, client, height: status.height, ruleVersion: status.ruleVersion,
        upgrade: status.upgrade ?? null, mintStartHeight: status.stats.mintStartHeight,
      } };
    } catch (error) {
      const nodeError = error instanceof NodeApiError ? error : null;
      const field = nodeError?.field;
      return { warning: {
        url: client.url, code: nodeError?.code ?? 'NODE_UNAVAILABLE', ...(field ? { field } : {}),
        ...(nodeError instanceof NodeWaitingForStartError ? { tipHeight: nodeError.tipHeight } : {}),
      } };
    }
  }
  private async readDigest(node: CheckedNode, height: number, read: NodeReadOptions): Promise<DigestOutcome> {
    try {
      return { node, digest: await node.client.digests(height, read) };
    } catch (error) {
      const code = error instanceof NodeApiError ? error.code : 'NODE_UNAVAILABLE';
      return { node, warning: { url: node.url, code } };
    }
  }
}

// Before the mint start /params answers only that the node is syncing, while /status says whether it is syncing or
// waiting for the start. /status decides, whichever answers first (preview, 2026-12-17: /params came first and the mint
// page said "syncing"). Any other /params error is thrown at once.
async function paramsUnlessSyncing<T>(paramsRead: Promise<T>, statusRead: Promise<unknown>): Promise<T> {
  try {
    return await paramsRead;
  } catch (error) {
    if (!(error instanceof NodeApiError) || error.code !== 'NODE_SYNCING') throw error;
    await withTimeout(statusRead, SYNCING_STATUS_WAIT_MS, 'no /status yet').catch((statusError: unknown) => {
      if (statusError instanceof NodeApiError) throw statusError;
    });
    throw error;
  }
}

// A root counts only when at least two thirds of the answering nodes report it (null roots never count), so one
// node, or one of two, can never decide the chain state on its own when the others disagree.
export function findAgreedRoot(roots: (string | null)[]): string | null | undefined {
  if (roots.length > 0 && roots.every((root) => root === null)) return null;
  const counts = new Map<string, number>();
  for (const root of roots) {
    if (root !== null) counts.set(root, (counts.get(root) ?? 0) + 1);
  }
  for (const [root, count] of counts) {
    if (count * 3 >= roots.length * 2) return root;
  }
  return undefined;
}

export function shuffledOrder(count: number): number[] {
  const order = Array.from({ length: count }, (_value, index) => index);
  const random = new Uint32Array(Math.max(count, 1));
  globalThis.crypto.getRandomValues(random);
  for (let index = count - 1; index > 0; index -= 1) {
    const swapIndex = random[index] % (index + 1);
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  return order;
}

export function createNodePool(urls: string[], options: {
  network: ZsatNetwork;
  clients?: NodeApiClient[];
  order?: (count: number) => number[];
}) {
  const clients = options.clients ?? urls.map((url) => new NodeApiClient(url));
  return new NodePool(clients, options.network, options.order);
}
