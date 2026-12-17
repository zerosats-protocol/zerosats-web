import { useEffect, useRef, useState } from 'preact/hooks';
import { isNodeDataSource } from '../api/node-data-source';
import type { TransactionSummary } from '../api';
import type { Locale } from '../i18n';
import { formatSats } from '../market/format-sats';
import type { Translator } from '../pages/page-types';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
import { MintReferralNotice } from './MintReferralNotice';
import { shownTransactionOutputs } from '../mint/mint-referral-outputs';
import { REFERRER_REGISTRATION_GRACE_BLOCKS } from 'zerosats-validator/consensus/params';
import { relayQuoteRemainingSeconds, relayVoucherShortfall } from '../wallet/relay-quote-state';
import { useP2aMarkerSats, walletFundsP2aMarker } from '../fees/p2a-marker';
import { walletTransactionCount } from '../fees/wallet-transaction-count';

interface TransactionSummaryDialogProps {
  summary: TransactionSummary;
  locale: Locale;
  t: Translator;
  onConfirm: () => void;
  onCancel: () => void;
  onRefreshQuote?: () => void;
  onBuyVouchers?: () => void;
  onSwitchSemi?: () => void;
  onWithoutReferral?: () => void;
}

// With a relay quote on screen the button drops the quote, and says so: as "Back" it was not found as the way to cancel
// (retest 2026-11-22). Every other summary keeps "Back".
export function summaryCancelKey(quoteSeconds: number | null): string {
  return quoteSeconds === null ? 'transaction.back' : 'transaction.cancelQuote';
}

export function TransactionSummaryDialog(props: TransactionSummaryDialogProps) {
  const { summary, locale, t, onConfirm, onCancel, onRefreshQuote, onBuyVouchers, onSwitchSemi,
    onWithoutReferral } = props;
  const [nowMs, setNowMs] = useState(Date.now());
  const p2aMarkerSats = useP2aMarkerSats();
  // Each transaction the wallet funds (not a node-paid relay) has a P2A marker output; the row shows their total.
  const showP2aMarker = p2aMarkerSats !== null && walletFundsP2aMarker(summary);
  const quoteSeconds = summary.transferRelayQuote && summary.transferRelayExpiresAt !== undefined
    ? relayQuoteRemainingSeconds(summary.transferRelayExpiresAt, nowMs) : null;
  const voucherShortfall = summary.transferRelayQuote && summary.transferVoucherAvailable !== undefined
    ? relayVoucherShortfall(
      (BigInt(summary.transferRelayQuote.requiredVouchers) + (summary.voucherTransferCount ?? 0n)).toString(),
      summary.transferVoucherAvailable,
    ) : 0n;
  const dialogRef = useRef<HTMLElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const refreshedQuoteId = useRef<string | null>(null);
  const formatVoucherCount = (count: bigint) => {
    const unit = count === 1n ? 'transaction.voucherSingular' : 'transaction.voucherPlural';
    return `${count.toLocaleString(locale)} ${t(unit)}`;
  };

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    backButtonRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!summary.transferRelayQuote) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [summary.transferRelayQuote]);
  useEffect(() => {
    const quoteId = summary.transferRelayQuote?.quoteId;
    if (quoteSeconds === 0 && quoteId && refreshedQuoteId.current !== quoteId) {
      refreshedQuoteId.current = quoteId;
      onRefreshQuote?.();
    }
  }, [quoteSeconds, onRefreshQuote]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusableSelector = 'button:not(:disabled), [href], input:not(:disabled), '
      + 'select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
    const focusableElements = dialogRef.current?.querySelectorAll<HTMLElement>(
      focusableSelector,
    );
    if (!focusableElements?.length) return;
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];
    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  };

  return <div class="modal-backdrop" role="presentation">
    <section
      class="transaction-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transaction-title"
      ref={dialogRef}
      onKeyDown={handleKeyDown}
    >
      <h2 id="transaction-title">{t('transaction.summaryTitle')}</h2>
      <p>{t('transaction.operation', { kind: t(`transaction.${summary.kind}`) })}</p>
      {summary.kind === 'referrer-registration' && <>
        <p>{t('wallet.referrerRegistrationFeeOnly')}</p>
        <p>{t('wallet.referrerPayoutCooldown', { blocks: REFERRER_REGISTRATION_GRACE_BLOCKS })}</p>
        <p>{t('wallet.referrerPayoutPrivacy')}</p>
      </>}
      {summary.kind === 'voucher-transfer'
        && <p>{t('wallet.voucherTransferIrreversible')}</p>}
      {summary.details?.map((detail, index) => <div class="transaction-fee-row"
        key={`${detail.label}-${index}`}>
        <span>{detail.label}</span>
        <strong>{detail.value}</strong>
      </div>)}
      {summary.mintReferralCode && !summary.mintWithoutReferral && <div class="transaction-fee-row">
        <span>{t('referral.codeLabel')}</span>
        <strong class="mono-value">{summary.mintReferralCode.length > 18
          ? `${summary.mintReferralCode.slice(0, 10)}…${summary.mintReferralCode.slice(-6)}`
          : summary.mintReferralCode}</strong>
      </div>}
      {summary.kind === 'mint' && <MintReferralNotice summary={summary} locale={locale} t={t}
        onWithoutReferral={onWithoutReferral} />}
      <h3>{t('transaction.outputs')}</h3>
      {summary.outputs.length === 0 && !showP2aMarker
        ? <p>{t('transaction.noOutputs')}</p>
        : shownTransactionOutputs(summary, t('transaction.purposeMintReferral')).map((output, index) => <div
          class="transaction-output-row"
          key={`${output.destination}-${index}`}
        >
          <span>{output.purpose}{(output.displayDestination ?? output.destination) === output.purpose
            ? ''
            : <> · {output.destinationKind === 'label'
              ? output.displayDestination ?? output.destination
              : <CopyableSensitiveIdentifier
                value={output.displayDestination ?? output.destination}
                t={t}
              />}</>}</span>
        <strong>{output.unit === 'vouchers'
          ? formatVoucherCount(output.amount)
          : output.unit === 'ZSAT'
            ? `${formatAtomicZsat(output.amount.toString(), undefined, locale)} ZSAT`
            : `${formatSats(output.amount, locale)} sats`}</strong>
        </div>)}
      {showP2aMarker && <div class="transaction-output-row">
        <span>{t('market.p2aMarker')}</span>
        <strong>{formatSats(p2aMarkerSats * BigInt(walletTransactionCount(summary)), locale)} sats</strong></div>}
      <div class="transaction-fee-row"><span>{t(
        summary.kind === 'transfer' || summary.kind === 'voucher-transfer'
          || summary.kind === 'referrer-registration'
          ? 'transaction.estimatedNetworkFee'
          : 'transaction.networkFee',
      )}</span>
        <strong>{summary.networkFeeSats !== null
          ? `${formatSats(summary.networkFeeSats, locale)} sats`
          : t(summary.networkFeePayer === 'node' ? 'transaction.feeEstimatePending' : 'transaction.feeShownByWallet')}
        </strong></div>
      {summary.networkFeePayer && <p class="transaction-detail">
        {summary.networkFeePayer === 'node'
          ? t('transaction.nodePaysNetworkFee')
          : t('transaction.walletPaysNetworkFee')}
      </p>}
      {summary.voucherDebitCount !== undefined && <div class="transaction-fee-row">
        <span>{t('transaction.vouchersDeducted')}</span>
        <strong>{formatVoucherCount(summary.voucherDebitCount)}</strong>
      </div>}
      {quoteSeconds !== null && <>
        {summary.transferRelayNodeChecked === false && <p class="inline-result" role="status">
          {t('wallet.relayNodeUnchecked')}
        </p>}
        <p class="transaction-detail">{t('wallet.relayPrivacyNotice', {
          count: summary.transferRelayQuote!.requiredVouchers,
        })}</p>
        <p class="transaction-detail" role="timer">{t('wallet.relayQuoteRemaining', {
          seconds: quoteSeconds,
        })}</p>
      </>}
      {voucherShortfall > 0n && <div class="privacy-payment-choice" role="group">
        <p class="inline-result" role="status">
          {t('wallet.fullPrivacyVoucherShortfall', { count: voucherShortfall.toString() })}
        </p>
        <button class="button button-quiet" type="button" onClick={onBuyVouchers}>
          {t('wallet.buyVouchers')}
        </button>
        <button class="button button-quiet" type="button" onClick={onSwitchSemi}>
          {t('wallet.useSemiPrivacyInstead')}
        </button>
      </div>}
      {/* Only a LIST burns, and it burns ZSAT; other operations show no burn line. */}
      {summary.burnAtomic !== undefined && summary.burnAtomic > 0n && <div class="transaction-fee-row">
        <span>{t('transaction.burnZsatAmount')}</span>
        <strong>{formatAtomicZsat(summary.burnAtomic.toString())} ZSAT</strong>
      </div>}
      {/* Nodes mode sends a real transaction; only the demo simulates it. */}
      <p>{t(isNodeDataSource ? 'transaction.walletConfirmNotice' : 'transaction.confirmNotice')}</p>
      <p class="transaction-consequence">{t('transaction.irreversible')}</p>
      {!isNodeDataSource && <p class="demo-note">{t('transaction.demoBroadcast')}</p>}
      <div class="transaction-dialog-actions">
        <button
          class="button button-quiet"
          ref={backButtonRef}
          onClick={onCancel}
        >{t(summaryCancelKey(quoteSeconds))}</button>
        <button class="button button-primary" onClick={onConfirm}
          disabled={quoteSeconds === 0 || voucherShortfall > 0n}>
          {t('transaction.confirmSignature')}
        </button>
      </div>
    </section>
  </div>;
}
