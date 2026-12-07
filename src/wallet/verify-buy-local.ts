// The checks on the agreed status view alone, used when the proof stages are switched off (see verify-buy.ts).
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import {
  findBuyableLot, findListing, isRecord, lowercaseHex, unverified, type BuySelection, type RecordValue,
} from './verify-buy-shared';

export interface LocalCheckInput {
  network: ZsatNetwork;
  selection: readonly BuySelection[];
  builtFrom: RecordValue;
  fetchLatestAgreedView: () => Promise<RecordValue>;
}

function stakesOf(view: RecordValue): RecordValue[] {
  const nodes = view.nodes;
  const stakes = isRecord(nodes) ? nodes.stakes : undefined;
  return Array.isArray(stakes) ? stakes.filter(isRecord) : [];
}

// The node payout of a listing is the payout script of the stake the node replay assigned when the LIST confirmed;
// with no assignment it is the no-referrer script, which is the wallet's own bundled value, not the node's word.
export function requireNodePayoutMatchesAssignment(
  view: RecordValue, listing: RecordValue, network: ZsatNetwork,
): void {
  const script = lowercaseHex(listing.nodePayoutScriptHex);
  if (script === '') unverified(`listing ${String(listing.id)} has no node payout script`);
  const assigned = listing.assignedStakeTxid;
  if (assigned === null || assigned === undefined) {
    const noReferrerScript = protocolDestinations(network).noReferrerPayoutScriptHex;
    if (noReferrerScript === null || script !== noReferrerScript.toLowerCase()) {
      unverified(`listing ${String(listing.id)} has no assigned node but pays a script other than the no-referrer one`);
    }
    return;
  }
  const stake = stakesOf(view).find((row) => lowercaseHex(row.stakeTxid) === lowercaseHex(assigned));
  if (!stake) return unverified(`the assigned stake of listing ${String(listing.id)} is not in the status view`);
  if (lowercaseHex(stake.nodePayoutScriptHex) !== script) {
    unverified(`the payout script of listing ${String(listing.id)} differs from its assigned stake's`);
  }
}

export async function runLocalChecks(input: LocalCheckInput): Promise<void> {
  if (input.selection.length === 0) unverified('no lots are selected');
  const latest = await input.fetchLatestAgreedView();
  for (const { listingTxid, lotIndex } of input.selection) {
    const built = findListing(input.builtFrom, listingTxid);
    requireNodePayoutMatchesAssignment(input.builtFrom, built, input.network);
    // The lot must still be open at the latest agreed height, with the same node payout the BUY was built for.
    const current = findListing(latest, listingTxid);
    findBuyableLot(current, lotIndex);
    requireNodePayoutMatchesAssignment(latest, current, input.network);
    if (lowercaseHex(current.nodePayoutScriptHex) !== lowercaseHex(built.nodePayoutScriptHex)
      || (current.assignedStakeTxid ?? null) !== (built.assignedStakeTxid ?? null)) {
      unverified(`the node assignment of listing ${listingTxid} changed while the BUY was being built`);
    }
  }
}
