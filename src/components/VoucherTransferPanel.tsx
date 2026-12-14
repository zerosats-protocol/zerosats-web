import { useEffect, useRef, useState } from 'preact/hooks';
import type { TransactionSummary, ZsatApi } from '../api';
import type { Translator } from '../pages/page-types';
import type { NodeSnapshot } from '../node/snapshot-types';
import { LineTailText } from './LineTailText';
import {
  getRequiredVouchers,
  isPrivacyPaymentModeAvailable,
  needsPrivacyPaymentChoice,
  selectPrivacyPaymentMode,
} from '../wallet/privacy-payment-mode';
import {
  createVoucherTransferSummary,
  getTransferableVoucherCount,
} from '../wallet/voucher-transfer';
import { PrivacyPaymentSelector, type PrivacyPaymentMode } from './PrivacyPaymentSelector';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
import { ACTIVE_DEMO_ADDRESS, ACTIVE_NETWORK } from '../node/network';
import { isNodeDataSource } from '../api/node-data-source';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { getWalletErrorMessageKey, getWalletErrorMessageValues } from '../wallet/error-message-key';
import {
  getValidatedRecipientAddress,
  validateRecipientAddress,
  type RecipientAddressResult,
} from '../wallet/recipient-address';
import { spendFailureCode } from '../wallet/pending-note-spends';

interface VoucherTransferPanelProps {
  api: ZsatApi;
  dataVersion: number;
  locale: string;
  simulationEnabled: boolean;
  snapshot: NodeSnapshot;
  t: Translator;
  onTransaction: (summary: TransactionSummary) => void;
  onBuyVouchers?: () => void;
}

export function VoucherTransferPanel(props: VoucherTransferPanelProps) {
  const { api, dataVersion, locale, simulationEnabled, snapshot, t, onTransaction, onBuyVouchers } = props;
  const [voucherBalance, setVoucherBalance] = useState(0n);
  const [walletAddress, setWalletAddress] = useState(() => getWalletSession()?.bitcoinAddress ?? '');
  const walletAddressRef = useRef(walletAddress);
  const [recipient, setRecipient] = useState('');
  const [amountText, setAmountText] = useState('');
  const [preference, setPreference] = useState<'auto' | PrivacyPaymentMode>('auto');
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [recipientValidation, setRecipientValidation] = useState<RecipientAddressResult>(
    { valid: false, error: 'ADDRESS_INVALID' },
  );
  const fullPrivacyDebit = getRequiredVouchers('TRANSFER', snapshot.feeRateSatPerVb);

  useEffect(() => subscribeToCurrentWalletValue(
    () => getWalletSession()?.bitcoinAddress ?? '',
    (address) => {
      if (address === walletAddressRef.current) return;
      walletAddressRef.current = address;
      setVoucherBalance(0n);
      setWalletAddress(address);
      setRecipient('');
      setAmountText('');
      setPreference('auto');
      setQuoteError(null);
    },
  ), []);

  useEffect(() => {
    let active = true;
    void api.getVoucherCount().then((count) => {
      if (active) setVoucherBalance(count);
    }).catch(() => {
      if (active) setVoucherBalance(0n);
    });
    return () => { active = false; };
  }, [api, dataVersion, walletAddress]);

  useEffect(() => {
    let active = true;
    void validateRecipientAddress(recipient, ACTIVE_NETWORK).then((result) => {
      if (active) setRecipientValidation(result);
    }).catch(() => {
      if (active) setRecipientValidation({ valid: false, error: 'ADDRESS_INVALID' });
    });
    return () => { active = false; };
  }, [recipient]);

  const amount = /^\d+$/.test(amountText) ? BigInt(amountText) : 0n;
  const voucherBalanceAfterTransfer = voucherBalance > amount ? voucherBalance - amount : 0n;
  const mode = selectPrivacyPaymentMode(
    preference,
    simulationEnabled || isNodeDataSource,
    voucherBalanceAfterTransfer,
    fullPrivacyDebit,
    'TRANSFER',
    ACTIVE_NETWORK,
  );
  const privacyChoiceRequired = needsPrivacyPaymentChoice(
    preference,
    simulationEnabled || isNodeDataSource,
    voucherBalanceAfterTransfer,
    fullPrivacyDebit,
    'TRANSFER',
    ACTIVE_NETWORK,
  );
  const transferableCount = getTransferableVoucherCount(
    voucherBalance,
    mode,
    fullPrivacyDebit,
  );
  const validatedRecipient = getValidatedRecipientAddress(recipientValidation, recipient);
  const recipientValid = validatedRecipient !== null;
  const recipientError = recipientValidation.valid ? null : recipientValidation.error;
  const summary = validatedRecipient !== null ? createVoucherTransferSummary({
    recipient: validatedRecipient,
    amount,
    mode,
    voucherBalance,
    voucherDebitCount: fullPrivacyDebit,
    purpose: t('wallet.voucherTransferOutput'),
    feeRateSatPerVb: snapshot.feeRateSatPerVb,
  }) : null;

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!summary || quoting) return;
    if (isNodeDataSource && mode === 'full') {
      setQuoting(true);
      setQuoteError(null);
      try {
        const { prepareNodeVoucherTransferQuote } = await import('../wallet/node-voucher-transfer');
        const relay = await prepareNodeVoucherTransferQuote(summary.voucherTransferRecipient!, amount);
        const required = BigInt(relay.quote.requiredVouchers);
        if (amount + required > voucherBalance) {
          const { cancelUnusedRelayQuote } = await import('../api/relay-cancel-quote');
          await cancelUnusedRelayQuote({
            nodeUrl: relay.nodeUrl, network: ACTIVE_NETWORK, quoteId: relay.quote.quoteId,
          });
          setQuoteError('TRANSFER_VOUCHERS_INSUFFICIENT');
          return;
        }
        onTransaction({
          ...summary,
          voucherDebitCount: required,
          transferRelayQuote: relay.quote,
          transferRelayNodeUrl: relay.nodeUrl,
          transferRelayNodeChecked: relay.relayNodeChecked,
          transferRelayExpiresAt: relay.expiresAt,
          voucherTransferRelayCreditsNeeded: relay.creditsNeeded,
          transferVoucherAvailable: voucherBalance,
        });
      } catch (error) {
        setQuoteError(typeof error === 'object' && error !== null && 'code' in error
          ? spendFailureCode(String(error.code)) : 'RELAY_UNKNOWN');
      } finally {
        setQuoting(false);
      }
      return;
    }
    onTransaction(summary);
  };

  return <section class="form-card voucher-transfer-card">
    <h2>{t('wallet.voucherTransferTitle')}</h2>
    <p><LineTailText text={t('wallet.voucherTransferIrreversible')} locale={locale} /></p>
    <form onSubmit={submit}>
      <label class="field-label" for="voucher-recipient">{t('wallet.recipient')}</label>
      {!isNodeDataSource && <div class="demo-input-note">
        <span>{t('wallet.demoAddress')}</span>
        <CopyableSensitiveIdentifier value={ACTIVE_DEMO_ADDRESS} t={t} />
      </div>}
      <input class="text-field mono" id="voucher-recipient" value={recipient} maxLength={116}
        placeholder={t('wallet.recipientFormatPending')}
        onInput={(event) => setRecipient((event.currentTarget as HTMLInputElement).value)} />
      <label class="field-label" for="voucher-amount">{t('wallet.voucherTransferAmount')}</label>
      <div class="amount-field">
        <input id="voucher-amount" type="text" inputMode="numeric" value={amountText}
          onInput={(event) => setAmountText((event.currentTarget as HTMLInputElement).value)} />
        <span>{t('wallet.voucherUnitPlural')}</span>
      </div>
    <p><LineTailText
      text={t('wallet.voucherTransferAvailable', { count: transferableCount.toString() })}
      locale={locale}
    /></p>
      <PrivacyPaymentSelector
        mode={mode}
        voucherCount={voucherBalanceAfterTransfer}
        fullPrivacyVoucherCount={fullPrivacyDebit}
        fullPrivacyEnabled={!isNodeDataSource || isPrivacyPaymentModeAvailable('TRANSFER', ACTIVE_NETWORK, 'full')}
        simulationEnabled={simulationEnabled || isNodeDataSource}
        choiceRequired={privacyChoiceRequired}
        t={t}
        onChange={setPreference}
        onBuyVouchers={onBuyVouchers}
      />
      {!recipient.trim() && <p class="inline-result" role="status">{t('wallet.recipientRequired')}</p>}
      {!!recipient.trim() && recipientError !== null && <p class="inline-result" role="alert">
        {t(recipientError === 'ADDRESS_INVALID'
          ? 'wallet.recipientInvalid'
          : `wallet.${recipientError}`)}
      </p>}
      {mode === 'semi' && fullPrivacyDebit !== null && simulationEnabled && amount > 0n
        && voucherBalanceAfterTransfer < fullPrivacyDebit
        && <p class="inline-result" role="status">
          {t('wallet.voucherTransferFullPrivacyInsufficient')}
        </p>}
      {amountText && recipientValid && !summary && <p class="inline-result" role="alert">
        {t(amount > transferableCount ? 'wallet.voucherTransferTooMany' : 'wallet.voucherTransferInvalid')}
      </p>}
      {!simulationEnabled && summary?.networkFeeSats === null && <p class="inline-result" role="status">
        {t('transaction.transferFeeUnavailable')}
      </p>}
      {quoteError && <p class="inline-result" role="alert">
        {t(getWalletErrorMessageKey(quoteError) ?? 'errors.relayUnknown', getWalletErrorMessageValues(quoteError))}
      </p>}
      <button class="button button-primary button-wide" type="submit"
        disabled={!summary || !(simulationEnabled || isNodeDataSource) || privacyChoiceRequired || quoting}>
        {t('wallet.voucherTransferReview')}
      </button>
    </form>
    {simulationEnabled && <p class="demo-note">
      <LineTailText text={t('wallet.demoWarning')} locale={locale} />
    </p>}
  </section>;
}
