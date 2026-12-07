// Scan v2, item 8 (validator a28947a89, ce9183040): each /market/lots view carries lotsDigest, a hash over every lot
// the query matches at its block. Where a node sent all of its lots, the site works the digest out from them: a node
// whose lots do not add up to its own digest is left out of the ladder. Nodes at the same height and block must give
// the same digest and total; when they do not, the lots keep the listing-txid order (node-market-lots.ts), as for the
// listing-height heuristics this backs up. A digest version this site does not know is not compared.
import { ACTIVE_NETWORK } from '../node/network';
import type { MarketLotsView } from './node-market-types';

// COPY of the validator's LOTS_DIGEST_VERSION (scan-digests), held equal by tests/market-lots-digest.test.ts.
export const KNOWN_LOTS_DIGEST_VERSION = 1;

export type DigestCheck<View extends MarketLotsView> = { views: View[]; dropped: number; disagreement: string | null };

const digested = (view: MarketLotsView) => view.lotsDigestVersion === KNOWN_LOTS_DIGEST_VERSION
  && view.lotsDigest !== undefined && view.blockHash !== undefined;

export async function checkLotsDigests<View extends MarketLotsView>(views: readonly View[]):
  Promise<DigestCheck<View>> {
  if (!views.some(digested)) return { views: [...views], dropped: 0, disagreement: null };
  const { lotsDigest } = await import('zerosats-validator/scan-digests');
  const addsUp = (view: View) => !digested(view) || view.total > view.lots.length || lotsDigest({
    network: ACTIVE_NETWORK, height: view.height, blockHash: view.blockHash ?? null,
    lots: view.lots.map((lot) => ({ ...lot, listedHeight: lot.listedHeight ?? null })),
  }) === view.lotsDigest;
  const kept = views.filter(addsUp);
  let disagreement: string | null = null;
  for (const view of kept.filter(digested)) {
    const differing = kept.find((other) => digested(other) && other.height === view.height
      && other.blockHash === view.blockHash && (other.lotsDigest !== view.lotsDigest || other.total !== view.total));
    if (differing) disagreement = `nodes at ${view.height} give different lot digests or totals`;
  }
  return { views: kept, dropped: views.length - kept.length, disagreement };
}
