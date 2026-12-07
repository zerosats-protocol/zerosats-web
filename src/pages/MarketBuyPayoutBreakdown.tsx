import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import type { NodeSnapshot } from '../node/snapshot-types';
import type { Translator } from './page-types';
import { getValidatorMarketBuyQuote } from '../market/market-policy';
import { NetworkFee } from '../components/NetworkFee';
import { CopyableSensitiveIdentifier } from '../components/CopyableSensitiveIdentifier';
import { ACTIVE_NETWORK } from '../node/network';

type MarketBuyQuote = ReturnType<typeof getValidatorMarketBuyQuote>;

// What the buyer pays besides the network fee: the lots' prices, the fixed fee and the P2A marker output. The
// anchor refunds are paid from the sellers' own anchor inputs, so they are not part of the buyer's cost.
export function buyerPaysBeforeNetworkFeeSats(quote: MarketBuyQuote, lotGrossSats: bigint,
  p2aMarkerSats?: bigint | null): bigint {
  return lotGrossSats + quote.fixedNodeFeeSats + (p2aMarkerSats ?? 0n);
}

export function MarketBuyPayoutBreakdown(props: {
  quote: MarketBuyQuote;
  lotGrossSats: bigint;
  p2aMarkerSats?: bigint | null;
  lotCount: number;
  sellerCount: number;
  snapshot: NodeSnapshot;
  locale: string;
  t: Translator;
  noReferrerPayoutAddress: string;
  referrerPayoutScriptHex?: string;
}) {
  const { quote, locale, t } = props;
  const buyerPaysSats = buyerPaysBeforeNetworkFeeSats(quote, props.lotGrossSats, props.p2aMarkerSats);
  const referrerAddress = quote.referrerSats > 0n && props.referrerPayoutScriptHex
    ? scriptHexToBitcoinAddress(props.referrerPayoutScriptHex, ACTIVE_NETWORK)
    : null;
  return <div class="market-breakdown">
    <div><span>{t('market.sellerShare')}</span>
      <strong class="mono">{quote.sellerSats.toLocaleString(locale)} sats</strong></div>
    <div><span>{t('market.nodeFeeIncludingFixed')}</span>
      <strong class="mono">{(quote.nodeSats + quote.fixedNodeFeeSats).toLocaleString(locale)} sats</strong></div>
    <div><span>{t(quote.referrerSats > 0n ? 'market.referrerShare' : 'market.protocolShare')}</span>
      <strong class="mono">{(quote.referrerSats + quote.noReferrerSats).toLocaleString(locale)} sats</strong></div>
    {props.p2aMarkerSats ? <div><span>{t('market.p2aMarker')}</span>
      <strong class="mono">{props.p2aMarkerSats.toLocaleString(locale)} sats</strong></div> : null}
    <div><span>{t('fees.networkFee')}</span>
      <NetworkFee snapshot={props.snapshot} t={t} locale={locale} type="BUY"
        params={{ lotCount: props.lotCount, sellerCount: props.sellerCount }} />
    </div>
    <div><span>{t('market.buyTotalBeforeNetworkFee')}</span>
      <strong class="mono">{buyerPaysSats.toLocaleString(locale)} sats</strong></div>
    {(props.noReferrerPayoutAddress && quote.noReferrerSats > 0n || referrerAddress) && <details>
      <summary>{t('market.details')}</summary>
      {quote.noReferrerSats > 0n && <><span>{t('market.protocolScript')}</span>{' '}
        <CopyableSensitiveIdentifier value={props.noReferrerPayoutAddress} t={t} /></>}
      {referrerAddress && <><span>{t('market.referrerShare')}</span>{' '}
        <CopyableSensitiveIdentifier value={referrerAddress} t={t} /></>}
    </details>}
  </div>;
}
