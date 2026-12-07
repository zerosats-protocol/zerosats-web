import { useEffect, useRef, useState } from 'preact/hooks';
import { onLotDeliveries, type LotDelivery } from '../wallet/anchor-presign-delivery';
import { presignsKeptInPageOnly, readPendingPresigns } from '../wallet/anchor-presigns';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { ACTIVE_NETWORK } from '../node/network';
import { isNodeDataSource } from '../api/node-data-source';
import { readPresignStatus, resumePresignDelivery, uploadableLots } from '../wallet/resume-presign-delivery';
import { nodeHost, presignNodeCounts, type PresignNodes } from './presign-node-counts';
import type { PendingPresigns } from '../wallet/anchor-presigns';

const ROUND_MS = 60_000;
// The node answers /status-view from a cache for a second after each read (validator node-api RESPONSE_CACHE_MS =
// 1_000), and the round read it just before the upload: a read right after the upload got the counts from before it,
// and the lots showed "Waiting to upload" until the next round, a minute later (regtest-nodes run of 75e0cf7).
export const PRESIGN_REREAD_DELAY_MS = 1_500;

// What a retry did: how many presignatures it uploads, or 'uploading' while an upload round still runs (Fable fifth
// review 2026-11-29 L-C).
export type PresignRetry = number | 'uploading';

// My listings' presignature state. One round, at load and once a minute, reads every agreeing node's /status-view
// once, counts the nodes holding each lot's presignature and uploads what this browser has to the nodes that lack it
// (Fable fourth review 2026-11-29 L-5). An upload round that sent something reads the counts once more after it ends,
// so the node counts, not the upload answer, say how many nodes hold a lot (L-1); one read for the whole round, not
// one per queued listing (fifth review L-A). A failed automatic round is reported (`onUnavailable`) only while this
// browser has presignatures queued: a wallet with none has nothing that waits on the nodes (fifth review L-B).
export function usePresignDeliveries(refreshKey: string, onUnavailable: () => void) {
  const [deliveries, setDeliveries] = useState<Record<string, LotDelivery>>({});
  const [presignNodesById, setPresignNodesById] = useState<Record<string, PresignNodes>>({});
  const [queuedById, setQueuedById] = useState<Record<string, boolean>>({});
  const [presignsInPageOnly, setPresignsInPageOnly] = useState(false);
  // Fable review 16, M-1: by lot, the nodes (host) that judged its presignature invalid, from the queue, and whether an
  // answering node lacks it and still takes it (missingOnNode): only then can Retry upload anything.
  const [rejectedById, setRejectedById] = useState<Record<string, string[]>>({});
  const [uploadableById, setUploadableById] = useState<Record<string, boolean>>({});
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;
  const retry = useRef<() => Promise<PresignRetry>>(async () => 0);
  // Another wallet account is another queue and other listings: start over for it (Fable sixth review L-ii).
  const ownerPk = getActiveDerivedWallet()?.ownerPk;
  useEffect(() => {
    const derived = getActiveDerivedWallet();
    if (!derived) return;
    let active = true;
    let queued = 0;
    let uploading: Promise<void> | null = null;
    let running: Promise<number> | null = null;
    let rereadTimer: number | undefined;
    let lastPending: PendingPresigns[] = [];
    const readCounts = async () => {
      const status = await readPresignStatus();
      if (active) {
        setPresignNodesById(presignNodeCounts(status.nodeStatuses.map((node) => node.statusView),
          status.silentNodeUrls));
        setUploadableById(uploadableLots(lastPending, status.nodeStatuses));
      }
      return status;
    };
    const startRound = async (): Promise<number> => {
      const identity = { ownerPk: derived.ownerPk };
      const pending = await readPendingPresigns(ACTIVE_NETWORK, identity);
      if (!active) return 0;
      lastPending = pending;
      setPresignsInPageOnly(presignsKeptInPageOnly(ACTIVE_NETWORK, identity));
      setRejectedById(Object.fromEntries(pending.flatMap((listing) => listing.presigns
        .filter((presign) => (presign.invalidOn?.length ?? 0) > 0)
        .map((presign) => [`${listing.revealTxid}:${presign.lotIndex}`, presign.invalidOn!.map(nodeHost)]))));
      queued = pending.length;
      setQueuedById(Object.fromEntries(pending.flatMap((listing) => listing.presigns.map((presign) => [
        `${listing.revealTxid}:${presign.lotIndex}`, true,
      ]))));
      if (!isNodeDataSource) return 0;
      const status = await readCounts();
      if (!active) return 0;
      const { uploads, delivery } = await resumePresignDelivery(status);
      if (uploads > 0) {
        const thisUpload = delivery.then(() => {
          if (uploading === thisUpload) uploading = null;
          window.clearTimeout(rereadTimer);
          rereadTimer = window.setTimeout(() => {
            if (active) void readCounts().catch(() => undefined);
          }, PRESIGN_REREAD_DELAY_MS);
        });
        uploading = thisUpload;
      }
      return uploads;
    };
    // A round asked for while one runs (the minute timer, a retry) is that round: the nodes are read once, and the
    // retry gets that round's upload count (Fable sixth review 2026-11-29 L-i).
    const round = () => running ??= startRound().finally(() => { running = null; });
    retry.current = async () => (uploading ? 'uploading' : round());
    const run = () => {
      void round().catch(() => {
        if (queued > 0) unavailable.current();
      });
    };
    run();
    const timer = window.setInterval(run, ROUND_MS);
    const stopListening = onLotDeliveries((revealTxid, lots) => {
      setDeliveries((current) => ({
        ...current,
        ...Object.fromEntries([...lots].map(([lotIndex, state]) => [`${revealTxid}:${lotIndex}`, state])),
      }));
    });
    return () => {
      active = false;
      retry.current = async () => 0;
      window.clearInterval(timer);
      window.clearTimeout(rereadTimer);
      stopListening();
    };
  }, [refreshKey, ownerPk]);
  return { deliveries, presignNodesById, queuedById, presignsInPageOnly, rejectedById, uploadableById,
    retry: () => retry.current() };
}
