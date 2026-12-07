import { statusLots } from '../wallet/anchor-presigns';

// How many of the agreeing nodes that answered hold a lot's anchor presignature. A lot one node holds and another
// lacks reads as listed on that one node only, instead of simply as listed (signet 2026-11-28: node 2 lacked a
// 130 sats/ZSAT lot's presignature for about a day while the page showed it as listed).
// presigned and answered count the nodes that answered; nodes adds the silent ones, for "1/2 nodes"; silent names
// them (host), so a lot every answering node holds reads "node X did not answer or disagrees with the other nodes"
// instead of offering Retry: an upload cannot reach a node that does not answer, and one that disagrees is not used.
export type PresignNodes = { presigned: number; nodes: number; answered: number; silent: string[] };

export function nodeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// Open lots only, keyed `${revealTxid}:${lotIndex}`. A node that answered and does not list an open lot counts as
// lacking it. silentNodeUrls: the configured nodes that gave no status (did not answer, or do not agree).
export function presignNodeCounts(statusViews: readonly Record<string, unknown>[],
  silentNodeUrls: readonly string[]): Record<string, PresignNodes> {
  const silent = silentNodeUrls.map(nodeHost);
  const answered = statusViews.length;
  const counts: Record<string, PresignNodes> = {};
  const perNode = statusViews.map((statusView) => statusLots(statusView));
  for (const lots of perNode) {
    for (const [txid, lotsOfListing] of lots) {
      for (const [lotIndex, lot] of lotsOfListing) {
        if (lot.status === 'open') {
          counts[`${txid}:${lotIndex}`] = { presigned: 0, nodes: answered + silent.length, answered, silent };
        }
      }
    }
  }
  for (const lots of perNode) {
    for (const [lotId, count] of Object.entries(counts)) {
      const [txid, lotIndex] = lotId.split(':');
      if (lots.get(txid)?.get(Number(lotIndex))?.presigned === true) count.presigned += 1;
    }
  }
  return counts;
}

// What My listings shows for an open lot from the node counts: listed on every configured node; listed on every node
// that answered while others were silent ('silent', no Retry); listed on some answering nodes only, with Retry when
// this browser holds the presignature ('partial') or a pointer to the browser that listed it ('partialElsewhere',
// so a 1/2 lot shows why Retry is missing); or on none of them.
// rejectedBy: the nodes that judged this browser's presignature invalid (the queue's invalidOn). Sending it again
// changes nothing, so such a lot reads "node X judged it invalid" ('partialRejected', no Retry), or 'invalid' when
// every answering node did (Fable review 16, M-1: the page showed only the latest upload's answers).
export type CountedDelivery = 'delivered' | 'silent' | 'partial' | 'partialElsewhere' | 'partialRejected' | 'waiting'
  | 'missing' | 'invalid';

export function countedDelivery(counts: PresignNodes, queued: boolean, rejectedBy: readonly string[] = []):
  CountedDelivery {
  if (counts.presigned > 0 && counts.presigned === counts.answered) {
    return counts.silent.length === 0 ? 'delivered' : 'silent';
  }
  if (counts.presigned > 0) return rejectedBy.length > 0 ? 'partialRejected' : queued ? 'partial' : 'partialElsewhere';
  if (rejectedBy.length > 0 && rejectedBy.length >= counts.answered) return 'invalid';
  return queued ? 'waiting' : 'missing';
}
