import type { Translator } from './page-types';
import type { ApiListing, ApiMarketLot } from '../api/types';
import type { NodeSnapshot } from '../node/snapshot-types';
import { NetworkFee } from '../components/NetworkFee';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { ANCHOR_REFUND_SATS_PER_SHARE } from 'zerosats-validator/consensus/params';
import type { LotDelivery } from '../wallet/anchor-presign-delivery';
import { countedDelivery, type PresignNodes } from '../market/presign-node-counts';
import type { SelectedMarketLot } from '../wallet/node-market-validation';
import { isCancellableLot, isOwnLotTrading, isUpgradeExpiredLot } from '../market/market-lots';

type MarketMineListingsProps = {
  t: Translator;
  snapshot: NodeSnapshot;
  locale: string;
  listings: ApiListing[];
  marketLots: ApiMarketLot[];
  loading?: boolean;
  connecting?: boolean;
  lotDeliveryById: Record<string, LotDelivery>;
  // Per open lot: how many of the agreeing nodes hold its presignature.
  presignNodesById?: Record<string, PresignNodes>;
  // Lots whose presignature this browser still has, and whether only this page holds them (storage unavailable).
  queuedById?: Record<string, boolean>;
  presignsInPageOnly?: boolean;
  // The nodes that judged a lot's presignature invalid, and the lots an answering node lacks and still takes.
  rejectedById?: Record<string, string[]>;
  uploadableById?: Record<string, boolean>;
  selectedCancelLots: SelectedMarketLot[];
  onToggle: (lot: SelectedMarketLot) => void;
  onCancel: () => void;
  // Ready once the seller's listings have loaded; a CANCEL does not need the market price.
  cancelAvailable: boolean;
  // false only in a build that shows example data without market transactions.
  transactionsSupported: boolean;
  onRetry: () => void;
};

export function MarketMineListings(props: MarketMineListingsProps) {
  const openListings = props.listings.filter((listing) => listing.status === 'open' || listing.status === 'pending');
  const selected = props.selectedCancelLots.filter((selection) => isCancellableLot(openListings, selection,
    props.marketLots));
  const refundSats = BigInt(selected.length) * ANCHOR_REFUND_SATS_PER_SHARE;

  return <section class="market-panel" role="tabpanel">
    <div class="market-panel-heading">
      <div><span class="eyebrow-muted">{props.t('market.myListings')}</span>
        <h2>{props.t('market.myListingsTitle')}</h2></div>
    </div>
    {props.presignsInPageOnly && <p class="market-disabled-note" role="status">{props.t('market.presignPageOnly')}</p>}
    {props.loading || props.connecting
      ? <div class="market-empty" role="status"><p>{props.t('market.loadingOwnListings')}</p></div>
      : openListings.length === 0
      ? <div class="market-empty"><p>{props.t('market.noOwnListings')}</p></div>
      : <ul class="market-lot-list">
        {openListings.map((listing) => <li key={listing.id}>
          <div class="market-mine-heading">
            {listing.status === 'pending' && <input type="checkbox" disabled />}
            <span class="sensitive-identifier" title={listing.id} aria-label={listing.id}>
              {formatSensitiveIdentifier(listing.id)}
            </span>
          </div>
          <span class="mono">{listing.priceSatsPerZsat.toLocaleString(props.locale)} sats/ZSAT</span>
          <small>{listing.status === 'pending'
            ? `${formatAtomicZsat(listing.amountAtomic.toString())} ZSAT · `
              + props.t('market.listingLotCount', { count: listing.lotCount })
            : props.t('market.cancelRemaining', {
              count: listing.lots?.filter((lot) => isCancellableLot([listing], { listingTxid: listing.id,
                lotIndex: lot.lotIndex }, props.marketLots)).length ?? 0,
              amount: formatAtomicZsat((listing.lots ?? []).reduce((total, lot) => (
                isCancellableLot([listing], { listingTxid: listing.id, lotIndex: lot.lotIndex }, props.marketLots)
                  ? total + BigInt(lot.valueAtomic) : total
              ), 0n).toString()),
            })} ·{' '}
            <span class="listing-status-tag">
              {props.t(listing.status === 'pending' ? 'market.presignPending' : 'market.open')}
            </span></small>
          {/* Before confirmation the lot indexes are not available from the node. */}
          {listing.status !== 'pending' && listing.lots?.map((lot) => {
            const lotIndex = lot.lotIndex;
            const lotId = `${listing.id}:${lotIndex}`;
            const trading = isOwnLotTrading(listing.id, lot, props.marketLots);
            // A lot expired by a rule upgrade is off the ladder: cancelling to get it back is all that is left.
            const expired = isUpgradeExpiredLot(lot);
            const canCancel = (lot.status === 'open' || expired) && !trading;
            const picked = props.selectedCancelLots.some((selectedLot) =>
              selectedLot.listingTxid === listing.id && selectedLot.lotIndex === lotIndex);
            const presignNodes = props.presignNodesById?.[lotId];
            const queued = props.queuedById?.[lotId] === true;
            const uploaded = props.lotDeliveryById[lotId];
            const rejectedBy = props.rejectedById?.[lotId] ?? [];
            const delivery = expired ? undefined : listing.status === 'pending' ? 'pending'
              // A failed upload is newer than the node counts; a delivered one is not taken over them (Fable fourth
              // review 2026-11-29 L-1): the counts are read again once an upload ends. Which nodes judged it invalid
              // comes from the queue (Fable review 16, M-1), so it stays shown after the upload that learned it.
              : uploaded === 'failed' ? uploaded
                : presignNodes === undefined ? uploaded : countedDelivery(presignNodes, queued, rejectedBy);
            // Retry only when an answering node lacks it and still takes it: a silent node cannot be reached, and a
            // node that judged it invalid would judge the same presignature again.
            const uploadable = props.uploadableById?.[lotId] === true;
            const canRetry = delivery === 'failed' || (delivery === 'partial' && uploadable);
            return <div class="market-mine-lot" key={lotIndex}>
              <label>
                {/* A lot picked earlier that cannot be cancelled right now stays ticked and can be unticked. */}
                <input type="checkbox" aria-label={`${listing.id}:${lotIndex}`}
                  disabled={!canCancel && !picked} checked={picked}
                  onChange={() => props.onToggle({ listingTxid: listing.id, lotIndex })} />
                <span>{props.t('market.cancelLot', { index: lotIndex + 1 })}</span>
              </label>
              <span>{formatAtomicZsat(lot.valueAtomic)} ZSAT</span>
              <span class="listing-status-tag">{props.t(trading && (lot.status === 'open' || expired)
                ? 'market.tradingPending' : lot.status === 'open'
                  ? 'market.cancelAvailable'
                  : expired ? 'market.lotStatus.upgradeExpired'
                  : `market.lotStatus.${lot.status === 'filled' ? 'sold' : 'cancelled'}`)}</span>
              {delivery !== undefined && <small class={`presign-delivery presign-delivery-${delivery}`}>
                {delivery === 'partial' || delivery === 'partialElsewhere' || delivery === 'partialRejected'
                  ? props.t(delivery === 'partial' ? 'market.presignPartial' : delivery === 'partialElsewhere'
                    ? 'market.presignPartialElsewhere' : 'market.presignPartialRejected',
                  { presigned: presignNodes!.presigned, nodes: presignNodes!.nodes, node: rejectedBy.join(', ') })
                  : delivery === 'silent' ? props.t('market.presignSilent', { presigned: presignNodes!.presigned,
                    nodes: presignNodes!.nodes, node: presignNodes!.silent.join(', ') })
                  : props.t(delivery === 'pending' ? 'market.presignPending'
                  : delivery === 'delivered' ? 'market.presignDelivered'
                    : delivery === 'missing' ? 'market.presignMissingBrowser'
                    : delivery === 'invalid' ? (presignNodes ? 'market.presignInvalidAll' : 'market.presignInvalid')
                      : delivery === 'failed' ? 'market.presignFailed' : 'market.presignWaiting')}
              </small>}
              {canRetry && <button type="button"
                onClick={props.onRetry}>{props.t('market.presignRetry')}</button>}
            </div>;
          })}
        </li>)}
      </ul>}
    {selected.length > 0 && <div class="market-breakdown">
      <div><span>{props.t('market.anchorRefund')}</span>
        <strong class="mono">{refundSats.toLocaleString(props.locale)} sats</strong></div>
    </div>}
    {selected.length > 0 && <div class="market-fees">
      <span>{props.t('fees.networkFee')}</span>
      <NetworkFee snapshot={props.snapshot} t={props.t} locale={props.locale} type="CANCEL"
        params={{}} />
    </div>}
    <button type="button" class="button button-primary button-wide"
      disabled={selected.length === 0 || !props.cancelAvailable} onClick={props.onCancel}>
      {props.t('market.cancelSelected', { count: selected.length })}
    </button>
    {selected.length === 0 && openListings.length > 0
      && <p class="market-disabled-note">{props.t('market.cancelSelectReason')}</p>}
    {!props.transactionsSupported && <p class="market-disabled-note">{props.t('market.demoOnlyAction')}</p>}
  </section>;
}
