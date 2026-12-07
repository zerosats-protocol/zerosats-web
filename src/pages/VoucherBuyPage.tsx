import { useState } from 'preact/hooks';
import { VOUCHER_PRICE_SATS } from 'zerosats-validator/consensus/params';
import { estimateNetworkFee } from '../fees/network-fee';
import { formatSats } from '../market/format-sats';
import { PageFrame } from '../components/PageFrame';
import { LineTailText } from '../components/LineTailText';
import type { PageProps } from './page-types';
import { DEFAULT_VOUCHER_BUY_COUNT, MAX_VOUCHER_BUY_COUNT, MIN_VOUCHER_BUY_COUNT,
  createVoucherBuySummary } from '../wallet/voucher-buy';
import { IS_DEMO_BUILD } from '../build-mode';
import { getMintProgress } from '../node/mint-progress';
import { isNodeDataSource } from '../api/node-data-source';
import { withNodeVoucherBuyCount } from '../wallet/node-transaction-summary';

export function VoucherBuyPage({ locale, t, snapshot, stage, onNavigate, onTransaction }:
  PageProps) {
  const [count, setCount] = useState(DEFAULT_VOUCHER_BUY_COUNT);
  // TODO: use the validator VOUCHER_BUY vsize estimate once exported; M5 shapes VOUCHER_BUY like MINT.
  const networkFeeSats = estimateNetworkFee('MINT', {}, snapshot.feeRateSatPerVb);
  const baseSummary = createVoucherBuySummary(
    count,
    networkFeeSats,
    t('wallet.voucherBuyDestination'),
    t('wallet.voucherBuyPayment'),
    t('wallet.voucherBuyOutput'),
  );
  const summary = baseSummary && isNodeDataSource ? withNodeVoucherBuyCount(baseSummary, count) : baseSummary;
  const countValid = Number.isSafeInteger(count)
    && count >= MIN_VOUCHER_BUY_COUNT
    && count <= MAX_VOUCHER_BUY_COUNT;
  const mintBlocksRemaining = getMintProgress(snapshot).remainingBlocks;
  const purchaseOpen = stage !== 'mint';
  const submit = (event: Event) => {
    event.preventDefault();
    if (!summary || !onTransaction) return;
    onTransaction(summary);
  };

  return <PageFrame locale={locale} t={t} eyebrow={t('wallet.eyebrow')} title={t('wallet.voucherBuyTitle')}
    subtitle={t('wallet.voucherBuySubtitle')}>
    <section class="form-card voucher-buy-card">
      <p><LineTailText text={t('wallet.voucherBuyDescription')} locale={locale} /></p>
      <form onSubmit={submit}>
        <label class="field-label" for="voucher-buy-count">{t('wallet.voucherBuyCount')}</label>
        <div class="amount-field">
          <input id="voucher-buy-count" type="number" min={MIN_VOUCHER_BUY_COUNT}
            max={MAX_VOUCHER_BUY_COUNT} step="1" value={count}
            onInput={(event) => setCount(Number((event.currentTarget as HTMLInputElement).value))} />
          <span>{t('wallet.voucherUnitPlural')}</span>
        </div>
        <dl class="voucher-buy-preview">
          <div><dt>{t('wallet.voucherBuyPrice')}</dt>
            <dd>{count} × {formatSats(VOUCHER_PRICE_SATS, locale)} sats</dd></div>
          <div><dt>{t('fees.networkFee')}</dt>
            <dd>{networkFeeSats === null ? t('fees.estimateUnavailable')
              : `${formatSats(networkFeeSats, locale)} sats`}</dd></div>
          <div><dt>{t('wallet.voucherBuyTotal')}</dt>
            <dd>{!summary ? '—' : `${formatSats(
              BigInt(count) * VOUCHER_PRICE_SATS + networkFeeSats!, locale,
            )} sats`}</dd></div>
          <div><dt>{t('wallet.voucherBuyDestinationLabel')}</dt>
            <dd>{t('wallet.voucherBuyDestination')}</dd></div>
        </dl>
        <p class="inline-result" role="note">
          <LineTailText text={t('wallet.voucherBuyIrreversible')} locale={locale} />
        </p>
        {!purchaseOpen && <p class="inline-result" role="status">
          {mintBlocksRemaining === null
            ? t('mint.startUnannounced')
            : t('wallet.voucherBuyMintClosed', { blocks: mintBlocksRemaining.toLocaleString(locale) })}
        </p>}
        {!countValid && <p class="inline-result" role="alert">
          {t('wallet.voucherBuyInvalidCount', { max: MAX_VOUCHER_BUY_COUNT.toLocaleString(locale) })}
        </p>}
        {!IS_DEMO_BUILD && !isNodeDataSource && <p class="inline-result" role="status">
          {t('wallet.voucherBuyUnavailable')}
        </p>}
        <button class="button button-primary button-wide" type="submit"
          disabled={!summary || !purchaseOpen || !(IS_DEMO_BUILD || isNodeDataSource)}>
          {t(isNodeDataSource ? 'wallet.voucherBuySignAndSend' : 'wallet.voucherBuyReview')}
        </button>
      </form>
      {IS_DEMO_BUILD && !isNodeDataSource && <p class="demo-note">{t('wallet.demoWarning')}</p>}
    </section>
    <button class="text-link" onClick={() => onNavigate('transfer')}>
      {t('nav.transfer')}<span aria-hidden="true">→</span>
    </button>
  </PageFrame>;
}
