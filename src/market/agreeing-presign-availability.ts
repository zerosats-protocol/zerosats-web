import { getAgreeingNodesForDisplay, getAgreeingNodesForWallet } from '../api/node-data-source';
import type { MarketLot } from '../pages/MarketBuyPanel';
import { marketLotKey, readBuyPresignAvailability, type BuyPresignStatuses } from './buy-presign-availability';

type LotRef = Pick<MarketLot, 'listingId' | 'lotIndex'>;

// Which lots a seller presignature makes buyable. The nodes of the display check are asked first; a lot none of them
// holds a presignature for is asked of the nodes that check left out (it stops waiting for a slow node) before it is
// reported not buyable: a BUY takes a verified presignature from any agreeing node, and the slow one may be the only
// node holding it (Fable review 2026-11-25, C6). Until those answer, onPartial gets the statuses without such lots: the
// ladder keeps them and the buy panel does not offer them yet.
export async function readAgreeingBuyPresignAvailability(
  lots: readonly LotRef[],
  onPartial: (statuses: BuyPresignStatuses) => void = () => undefined,
): Promise<BuyPresignStatuses> {
  const display = await getAgreeingNodesForDisplay();
  const statuses = await readBuyPresignAvailability(display.nodes.map((node) => node.client), lots);
  const unresolved = lots.filter((lot) => statuses[marketLotKey(lot)] !== 'ready');
  if (unresolved.length === 0 || display.nodes.length >= display.configuredCount) return statuses;
  onPartial(Object.fromEntries(Object.entries(statuses).filter(([, status]) => status === 'ready')));
  const asked = new Set(display.nodes.map((node) => node.url));
  // When the full check fails (the nodes disagree, or none answers), the display nodes' answer stands.
  const others = await getAgreeingNodesForWallet()
    .then(({ nodes }) => nodes.filter((node) => !asked.has(node.url)).map((node) => node.client), () => []);
  if (others.length === 0) return statuses;
  const more = await readBuyPresignAvailability(others, unresolved);
  for (const lot of unresolved) {
    const key = marketLotKey(lot);
    if (more[key] === 'ready') statuses[key] = 'ready';
  }
  return statuses;
}
