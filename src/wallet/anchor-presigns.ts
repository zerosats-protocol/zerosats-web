// LIST anchor presignatures (validator 08w ⑤): after the LIST confirms, the seller sends them to every node, which
// verifies and keeps them for buyers. Until each lot closes they are kept in this browser (not secret, but kept
// private: namespaced by network and a hash of the wallet identity) and sent again later. A full node store
// (PRESIGN_STORE_FULL, HTTP 503) or the node's rate limit is retried with backoff.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { walletStorageKey } from './view-key-indexes';
import { loadWalletBrowser } from './wallet-browser-loader';

const STORAGE_PREFIX = 'zsat:anchor-presigns';
const RETRY_DELAYS_MS = [5_000, 15_000, 45_000, 120_000];
// Node answers that mean "try again later": a full store (503), the global rate limit (429), or a failed request.
// LISTING_NOT_YET_CONFIRMED stays queued until the LIST confirmation or a later node status check (a node may still
// be a block behind when the confirmation arrives); the lot shows as waiting, not failed.
export const LISTING_NOT_YET_CONFIRMED = 'LISTING_NOT_YET_CONFIRMED';
const RETRYABLE = /^(PRESIGN_STORE_FULL|RATE_LIMITED)$|fetch|network/i;
// Final answers about one lot (validator, after dabe7b61d): a wrong signature or amount is never worth sending again,
// and a closed lot needs no presignature any more.
const INVALID = 'ANCHOR_PRESIGN_INVALID';
const CLOSED = 'LISTING_CLOSED';

// closedOn and invalidOn: the nodes that called the lot closed or its presignature invalid. Such a node is not sent
// it again, but one node's word does not drop it for the others (CTO, 2026-11-30).
export type QueuedPresign = { lotIndex: number; psbt: string; closedOn?: string[]; invalidOn?: string[] };
export type PendingPresigns = { revealTxid: string; presigns: QueuedPresign[] };
export type SubmitResult = { nodeUrl: string; lotIndex: number; stored?: boolean; duplicate?: boolean; error?: string };
type Identity = { ownerPk?: string; zsatAddress?: string };

// Each queue's storage key, kept once worked out, so presignsKeptInPageOnly can answer at once.
const storageKeys = new Map<string, string>();
const identityId = (network: ZsatNetwork, identity: Identity) => `${network}:${identity.ownerPk ?? ''}:${
  identity.zsatAddress ?? ''}`;

async function storageKey(network: ZsatNetwork, identity: Identity) {
  const id = identityId(network, identity);
  const key = storageKeys.get(id) ?? await walletStorageKey(STORAGE_PREFIX, network, identity);
  storageKeys.set(id, key);
  return key;
}

// Without browser storage (blocked, full, or a test) the queue lives in memory for this page. pageOnlyKeys: the queues
// whose last write did not reach browser storage, so this page holds the only up-to-date copy (an older one may still
// be stored, and must not be read back) and My listings says to wait for the upload before reloading.
const memoryQueues = new Map<string, PendingPresigns[]>();
const pageOnlyKeys = new Set<string>();

export function presignsKeptInPageOnly(network: ZsatNetwork, identity: Identity): boolean {
  const key = storageKeys.get(identityId(network, identity));
  return key !== undefined && pageOnlyKeys.has(key) && (memoryQueues.get(key)?.length ?? 0) > 0;
}

export async function readPendingPresigns(network: ZsatNetwork, identity: Identity): Promise<PendingPresigns[]> {
  const key = await storageKey(network, identity);
  if (pageOnlyKeys.has(key)) return memoryQueues.get(key) ?? [];
  try {
    const stored = globalThis.localStorage?.getItem(key);
    if (stored === undefined || stored === null) return memoryQueues.get(key) ?? [];
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed as PendingPresigns[] : [];
  } catch {
    return memoryQueues.get(key) ?? [];
  }
}

async function writePendingPresigns(network: ZsatNetwork, identity: Identity, pending: PendingPresigns[]) {
  const key = await storageKey(network, identity);
  memoryQueues.set(key, pending);
  try {
    if (!globalThis.localStorage) throw new Error('no browser storage');
    globalThis.localStorage.setItem(key, JSON.stringify(pending));
    pageOnlyKeys.delete(key);
  } catch {
    pageOnlyKeys.add(key);
  }
}

export async function rememberPresigns(network: ZsatNetwork, identity: Identity, listing: PendingPresigns) {
  const pending = await readPendingPresigns(network, identity);
  const others = pending.filter((entry) => entry.revealTxid !== listing.revealTxid);
  await writePendingPresigns(network, identity, [...others, listing]);
}

const done = (result: SubmitResult) => result.stored === true || result.duplicate === true;

// Whether a node still gets this presignature: it has called the lot neither closed nor invalid.
export function sendsTo(presign: QueuedPresign, nodeUrl: string): boolean {
  return !presign.closedOn?.includes(nodeUrl) && !presign.invalidOn?.includes(nodeUrl);
}

// A lot leaves the queue once more than half of the configured nodes call it closed, or once every configured node
// has called it closed or invalid: until then the nodes that have not keep getting it.
function withNodeAnswers(presign: QueuedPresign, closed: readonly string[], invalid: readonly string[],
  configuredCount: number): QueuedPresign | null {
  const closedOn = [...new Set([...presign.closedOn ?? [], ...closed])];
  const invalidOn = [...new Set([...presign.invalidOn ?? [], ...invalid])];
  if (closedOn.length * 2 > configuredCount) return null;
  if (new Set([...closedOn, ...invalidOn]).size >= configuredCount) return null;
  return { ...presign, ...(closedOn.length ? { closedOn } : {}), ...(invalidOn.length ? { invalidOn } : {}) };
}

export type StatusLot = { status: string; presigned: boolean };

export function statusLots(statusView: Record<string, unknown>): Map<string, Map<number, StatusLot>> {
  const listings = (statusView.market as { listings?: unknown } | undefined)?.listings;
  const result = new Map<string, Map<number, StatusLot>>();
  if (!Array.isArray(listings)) return result;
  for (const listing of listings) {
    if (typeof listing?.id !== 'string' || !Array.isArray(listing.lots)) continue;
    const lots = new Map<number, StatusLot>();
    for (const lot of listing.lots) {
      if (!Number.isSafeInteger(lot?.lotIndex) || typeof lot.status !== 'string') continue;
      lots.set(lot.lotIndex, { status: lot.status, presigned: lot.presigned === true });
    }
    result.set(listing.id.toLowerCase(), lots);
  }
  return result;
}

export type NodeStatus = { nodeUrl: string; lots: Map<string, Map<number, StatusLot>> };

// A node whose status view shows the lot no longer open counts as calling it closed (withNodeAnswers).
export async function removeClosedPresigns(network: ZsatNetwork, identity: Identity, nodes: readonly NodeStatus[],
  configuredCount: number): Promise<void> {
  const pending = await readPendingPresigns(network, identity);
  const updated = pending.map((entry) => ({ ...entry, presigns: entry.presigns.flatMap((presign) => {
    const closed = nodes.filter((node) => {
      const status = node.lots.get(entry.revealTxid.toLowerCase())?.get(presign.lotIndex)?.status;
      return status !== undefined && status !== 'open';
    }).map((node) => node.nodeUrl);
    return withNodeAnswers(presign, closed, [], configuredCount) ?? [];
  }) })).filter((entry) => entry.presigns.length > 0);
  await writePendingPresigns(network, identity, updated);
}

// One submission round per call: the validator would otherwise retry LISTING_NOT_YET_CONFIRMED itself every ten
// minutes. The page starts another round when the LIST confirms or a node status check finds missing presignatures.
async function submitPresignsOnce(nodeUrls: readonly string[], listing: PendingPresigns): Promise<SubmitResult[]> {
  const { submitAnchorPresigns } = await loadWalletBrowser();
  return await submitAnchorPresigns({ nodeUrls, ...listing, maxRounds: 1 }) as SubmitResult[];
}

// Sends one listing's presignatures to every node until each node stored them (or already had them), retrying the
// retryable answers with backoff. onBusy tells the page to show "Node busy, retrying". Returns the last answers.
export async function submitPresignsWithRetry(options: {
  nodeUrls: readonly string[];
  listing: PendingPresigns;
  onBusy?: (busy: boolean) => void;
  wait?: (ms: number) => Promise<void>;
}): Promise<SubmitResult[]> {
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolveWait) => setTimeout(resolveWait, ms)));
  let nodeUrls = [...options.nodeUrls];
  const answers = new Map<string, SubmitResult>();
  for (let attempt = 0; ; attempt += 1) {
    const results = await submitPresignsOnce(nodeUrls, options.listing);
    for (const result of results) answers.set(`${result.nodeUrl}#${result.lotIndex}`, result);
    const retry = results.filter((result) => !done(result) && RETRYABLE.test(result.error ?? ''));
    if (retry.length === 0 || attempt >= RETRY_DELAYS_MS.length) break;
    options.onBusy?.(true);
    await wait(RETRY_DELAYS_MS[attempt]);
    nodeUrls = [...new Set(retry.map((result) => result.nodeUrl))];
  }
  options.onBusy?.(false);
  return [...answers.values()];
}

// After a round: each node that called a lot closed or its presignature invalid is recorded on it and not sent it
// again; the lot leaves the queue as withNodeAnswers says. Returns the lots a node rejected as invalid, for the page
// to show (a closed lot is dropped silently).
export async function settlePresigns(
  network: ZsatNetwork,
  identity: Identity,
  revealTxid: string,
  results: readonly SubmitResult[],
  configuredCount: number,
): Promise<{ invalidLots: number[] }> {
  const answering = (lotIndex: number, error: string) => results
    .filter((result) => result.lotIndex === lotIndex && result.error === error).map((result) => result.nodeUrl);
  const invalidLots = [...new Set(results.filter((result) => result.error === INVALID)
    .map((result) => result.lotIndex))];
  const pending = await readPendingPresigns(network, identity);
  const updated = pending
    .map((entry) => (entry.revealTxid === revealTxid
      ? { ...entry, presigns: entry.presigns.flatMap((presign) => withNodeAnswers(presign,
        answering(presign.lotIndex, CLOSED), answering(presign.lotIndex, INVALID), configuredCount) ?? []) }
      : entry))
    .filter((entry) => entry.presigns.length > 0);
  await writePendingPresigns(network, identity, updated);
  return { invalidLots: invalidLots.sort((left, right) => left - right) };
}
