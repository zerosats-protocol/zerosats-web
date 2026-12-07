// Background delivery of queued LIST anchor presignatures. The queue survives a closed tab; confirmation and node
// status checks trigger another round. A Web Lock prevents two tabs from uploading the same listing concurrently.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { LISTING_NOT_YET_CONFIRMED, readPendingPresigns, removeClosedPresigns, sendsTo, settlePresigns, statusLots,
  submitPresignsWithRetry, type NodeStatus, type PendingPresigns } from './anchor-presigns';

export type LotDelivery = 'waiting' | 'delivered' | 'invalid' | 'failed';
type Identity = { ownerPk?: string; zsatAddress?: string };
type Listener = (revealTxid: string, lots: ReadonlyMap<number, LotDelivery>) => void;

const LOCK_PREFIX = 'zsat-anchor-presigns';
const deliveries = new Map<string, Map<number, LotDelivery>>();
const listeners = new Set<Listener>();
type DeliveryOptions = {
  network: ZsatNetwork;
  identity: Identity;
  nodeUrls: readonly string[];
  // The nodes the agreement check asked: a lot leaves the queue on a majority of these (anchor-presigns.ts).
  configuredCount: number;
  nodeStatuses?: readonly { nodeUrl: string; statusView: Record<string, unknown> }[];
  confirmed?: boolean;
  locks?: LockManager | null;
};
type ActiveDelivery = { promise: Promise<void>; rerun?: DeliveryOptions };
const activeDeliveries = new Map<string, ActiveDelivery>();

export function lotDeliveries(revealTxid: string): ReadonlyMap<number, LotDelivery> {
  return deliveries.get(revealTxid) ?? new Map();
}

export function onLotDeliveries(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish(revealTxid: string, lots: Map<number, LotDelivery>) {
  deliveries.set(revealTxid, lots);
  for (const listener of listeners) listener(revealTxid, lots);
}

// The listing's presignatures a node lacks and still gets: its lot is open there and not presigned.
export function missingOnNode(listing: PendingPresigns, node: NodeStatus) {
  return listing.presigns.filter((presign) => {
    const lot = node.lots.get(listing.revealTxid.toLowerCase())?.get(presign.lotIndex);
    return lot?.status === 'open' && lot.presigned === false && sendsTo(presign, node.nodeUrl);
  });
}

// Without status views: the nodes grouped by the presignatures each still gets, one upload per group (usually one).
function uploadGroups(listing: PendingPresigns, nodeUrls: readonly string[]) {
  const groups = new Map<string, { nodeUrls: string[]; listing: PendingPresigns }>();
  for (const nodeUrl of nodeUrls) {
    const presigns = listing.presigns.filter((presign) => sendsTo(presign, nodeUrl));
    if (presigns.length === 0) continue;
    const key = presigns.map((presign) => presign.lotIndex).join(',');
    const group = groups.get(key) ?? { nodeUrls: [], listing: { ...listing, presigns } };
    group.nodeUrls.push(nodeUrl);
    groups.set(key, group);
  }
  return [...groups.values()];
}

async function deliverListing(options: DeliveryOptions, listing: PendingPresigns,
  nodeStatuses?: readonly NodeStatus[]) {
  const { network, identity, nodeUrls } = options;
  publish(listing.revealTxid, new Map(listing.presigns.map((presign) => [presign.lotIndex, 'waiting'])));
  let results;
  try {
    if (nodeStatuses) {
      results = [];
      for (const node of nodeStatuses) {
        const missing = missingOnNode(listing, node);
        if (missing.length === 0) continue;
        results.push(...await submitPresignsWithRetry({
          nodeUrls: [node.nodeUrl], listing: { ...listing, presigns: missing },
        }));
      }
    } else {
      results = [];
      for (const group of uploadGroups(listing, nodeUrls)) results.push(...await submitPresignsWithRetry(group));
    }
  } catch {
    publish(listing.revealTxid, new Map(listing.presigns.map((presign) => [presign.lotIndex, 'failed'])));
    return;
  }
  const { invalidLots } = await settlePresigns(network, identity, listing.revealTxid, results, options.configuredCount);
  const undelivered = results.filter((result) => !result.stored && !result.duplicate);
  // A node that has not indexed the LIST yet is not a failure: the lot waits for the next status check.
  const failed = new Set(undelivered.filter((result) => result.error !== LISTING_NOT_YET_CONFIRMED)
    .map((result) => result.lotIndex));
  const waiting = new Set(undelivered.map((result) => result.lotIndex));
  publish(listing.revealTxid, new Map(listing.presigns.map((presign) => [presign.lotIndex,
    invalidLots.includes(presign.lotIndex) ? 'invalid'
      : failed.has(presign.lotIndex) ? 'failed'
        : waiting.has(presign.lotIndex) ? 'waiting' : 'delivered',
  ])));
}

async function deliverAll(options: DeliveryOptions, nodeStatuses?: readonly NodeStatus[]) {
  const { network, identity } = options;
  if (nodeStatuses?.length) await removeClosedPresigns(network, identity, nodeStatuses, options.configuredCount);
  for (const listing of await readPendingPresigns(network, identity)) {
    await deliverListing(options, listing, nodeStatuses);
  }
}

type LockManager = { request(name: string, options: { ifAvailable: boolean }, task: (lock: unknown) => Promise<void>):
  Promise<void> };

// Starts delivering every queued listing in the background and returns at once. Call it after a LIST broadcast and
// on each visit. A confirmation arriving during an upload queues one more round after that upload finishes.
export function startPresignDelivery(options: DeliveryOptions): Promise<void> {
  const deliveryKey = `${options.network}:${options.identity.ownerPk ?? options.identity.zsatAddress ?? ''}`;
  const active = activeDeliveries.get(deliveryKey);
  if (active) {
    if (options.confirmed) {
      active.rerun = options;
      return active.promise;
    }
    return Promise.resolve();
  }
  const state: ActiveDelivery = { promise: Promise.resolve() };
  activeDeliveries.set(deliveryKey, state);
  const delivery = async () => {
    try {
      let next: DeliveryOptions | undefined = options;
      while (next) {
        const current = next;
        const locks = current.locks === undefined
          ? (globalThis.navigator as { locks?: LockManager } | undefined)?.locks ?? null
          : current.locks;
        const run = () => deliverAll(current,
          current.nodeStatuses?.map((node) => ({ nodeUrl: node.nodeUrl, lots: statusLots(node.statusView) })));
        if (locks) {
          await locks.request(`${LOCK_PREFIX}:${current.network}`, { ifAvailable: !current.confirmed },
            async (lock) => {
              if (lock) await run();
            });
        } else {
          await run();
        }
        next = state.rerun;
        state.rerun = undefined;
      }
    } finally {
      activeDeliveries.delete(deliveryKey);
    }
  };
  // The caller does not wait; a failure leaves the queue for the next visit.
  state.promise = delivery().catch(() => undefined);
  return state.promise;
}
