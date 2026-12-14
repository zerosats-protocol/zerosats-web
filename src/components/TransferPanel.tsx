import { useEffect, useState } from 'preact/hooks';
import type { TransactionSummary, ZsatApi } from '../api';
import { getTransferFeeEstimate } from '../fees/network-fee';
import type { NodeSnapshot } from '../node/snapshot-types';
import { wholeZsatToAtomic } from '../market/atomic-zsat';
import { parseZsatAmount } from '../market/format-atomic-zsat';
import { formatSats } from '../market/format-sats';
import { getBalanceShortfall } from '../wallet/balance-shortfall';
import {
  getRequiredVouchers, isPrivacyPaymentModeAvailable, needsPrivacyPaymentChoice, selectPrivacyPaymentMode,
} from '../wallet/privacy-payment-mode';
import type { Translator } from '../pages/page-types';
import { PrivacyPaymentSelector, type PrivacyPaymentMode } from './PrivacyPaymentSelector';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
import { LineTailText } from './LineTailText';
import { ACTIVE_DEMO_ADDRESS, ACTIVE_NETWORK } from '../node/network';
import { cancelUnusedRelayQuote } from '../api/relay-cancel-quote';
import { createTransferTransactionOutput } from '../api/transaction-output-builders';
import {
  getValidatedRecipientAddress,
  validateRecipientAddress,
  type RecipientAddressResult,
} from '../wallet/recipient-address';
import { isNodeDataSource } from '../api/node-data-source';
import { createNodeTransferSummary } from '../wallet/node-transaction-summary';
import { getWalletErrorMessageKey, getWalletErrorMessageValues } from '../wallet/error-message-key';
import { relayVoucherShortfall } from '../wallet/relay-quote-state';
import { spendFailureCode } from '../wallet/pending-note-spends';

interface TransferPanelProps {
  api: ZsatApi;
  dataVersion: number;
  locale: string;
  snapshot: NodeSnapshot;
  availableZsat: bigint;
  recipient: string;
  simulationEnabled: boolean;
  regtestConnected: boolean;
  t: Translator;
  onRecipientChange: (recipient: string) => void;
  onTransaction?: (summary: TransactionSummary) => void;
  onBuyVouchers?: () => void;
}

export function TransferPanel(props: TransferPanelProps) {
  const {
    api,
    dataVersion,
    locale,
    snapshot,
    availableZsat,
    recipient,
    simulationEnabled,
    regtestConnected,
    t,
    onRecipientChange,
    onTransaction,
    onBuyVouchers,
  } = props;
  const [amountText, setAmountText] = useState('');
  const [voucherCount, setVoucherCount] = useState(0n);
  const [privacyPreference, setPrivacyPreference] = useState<'auto' | PrivacyPaymentMode>('auto');
  const [proof, setProof] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [relayError, setRelayError] = useState<string | null>(null);
  const [voucherShortfall, setVoucherShortfall] = useState<bigint | null>(null);
  const [recipientTouched, setRecipientTouched] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [recipientValidation, setRecipientValidation] = useState<RecipientAddressResult>(
    { valid: false, error: 'ADDRESS_INVALID' },
  );

  useEffect(() => {
    let active = true;
    // Unreadable in nodes mode until local note scanning lands: keep zero vouchers, which only hides full privacy.
    void api.getVoucherCount().then((count) => {
      if (active) setVoucherCount(count);
    }).catch(() => {
      if (active) setVoucherCount(0n);
    });
    return () => { active = false; };
  }, [api, dataVersion]);

  useEffect(() => {
    let active = true;
    void validateRecipientAddress(recipient, ACTIVE_NETWORK).then((result) => {
      if (active) setRecipientValidation(result);
    }).catch(() => {
      if (active) setRecipientValidation({ valid: false, error: 'ADDRESS_INVALID' });
    });
    return () => { active = false; };
  }, [recipient]);

  const voucherDebit = getRequiredVouchers('TRANSFER', snapshot.feeRateSatPerVb);
  const transactionsEnabled = simulationEnabled || isNodeDataSource;
  const selectedMode = selectPrivacyPaymentMode(
    privacyPreference,
    transactionsEnabled,
    voucherCount,
    voucherDebit,
    'TRANSFER',
    ACTIVE_NETWORK,
  );
  const privacyChoiceRequired = needsPrivacyPaymentChoice(
    privacyPreference,
    transactionsEnabled,
    voucherCount,
    voucherDebit,
    'TRANSFER',
    ACTIVE_NETWORK,
  );
  const selectedAmount = parseZsatAmount(amountText);
  const balanceShortfall = getBalanceShortfall(selectedAmount, availableZsat);
  const transferFeeEstimate = getTransferFeeEstimate(snapshot.feeRateSatPerVb);
  const estimatedTransferFeeSats = transferFeeEstimate.networkFeeSats;
  const feeEstimateUnavailable = estimatedTransferFeeSats === null;
  const transferUnavailable = !simulationEnabled && feeEstimateUnavailable;
  const validatedRecipient = getValidatedRecipientAddress(recipientValidation, recipient);
  const recipientValid = validatedRecipient !== null;
  const recipientError = recipientValidation.valid ? null : recipientValidation.error;

  const submitTransfer = async (event: Event) => {
    event.preventDefault();
    if (!canBuildTransfer || validatedRecipient === null) return;
    if (isNodeDataSource) {
      setRelayError(null);
      setVoucherShortfall(null);
      let relay;
      if (selectedMode === 'full') {
        setQuoting(true);
        try {
          const { prepareNodeFullTransferQuote } = await import('../wallet/node-transfer-relay');
          relay = await prepareNodeFullTransferQuote(
            validatedRecipient,
            selectedAmount! * (await import('zerosats-validator/consensus/params')).ATOMIC_PER_ZSAT,
          );
          const shortfall = relayVoucherShortfall(relay.quote.requiredVouchers, voucherCount);
          if (shortfall > 0n) {
            await cancelUnusedRelayQuote({ nodeUrl: relay.nodeUrl, network: ACTIVE_NETWORK,
              quoteId: relay.quote.quoteId });
            setVoucherShortfall(shortfall);
            return;
          }
        } catch (error) {
          const code = typeof error === 'object' && error !== null && 'code' in error
            ? spendFailureCode(String(error.code)) : 'RELAY_UNKNOWN';
          setRelayError(code);
          return;
        } finally {
          setQuoting(false);
        }
      }
      onTransaction?.(createNodeTransferSummary({
        recipient: validatedRecipient,
        amountZsat: selectedAmount!,
        networkFeeSats: estimatedTransferFeeSats,
        privacyMode: selectedMode,
        voucherDebit: voucherDebit ?? 0n,
        purpose: t('transaction.purposeTransfer'),
        relay,
        availableVouchers: voucherCount,
      }));
      return;
    }
    setProof(true);
    window.setTimeout(() => {
      setProof(false);
      onTransaction?.({
        kind: 'transfer',
        outputs: [createTransferTransactionOutput(
          validatedRecipient,
          wholeZsatToAtomic(selectedAmount!),
          t('transaction.purposeTransfer'),
        )],
        networkFeeSats: estimatedTransferFeeSats,
        burnSats: 0n,
        networkFeePayer: selectedMode === 'full' ? 'node' : 'wallet',
        voucherDebitCount: selectedMode === 'full' ? voucherDebit ?? 0n : 0n,
      });
    }, 1_800);
  };

  const canBuildTransfer = transactionsEnabled && !regtestConnected && recipientValid
    && selectedAmount !== null && selectedAmount > 0n && balanceShortfall === 0n && !privacyChoiceRequired;

  return <section class="transfer-card">
    <div class="section-heading">
      <div>
        <span class="eyebrow-muted">{t('wallet.privateAction')}</span>
        <h2>{t('wallet.send')}</h2>
      </div>
      <span class="transfer-glyph">↗</span>
    </div>
    <form onSubmit={submitTransfer}>
      <label class="field-label" for="recipient">{t('wallet.recipient')}</label>
      {!isNodeDataSource && <div class="demo-input-note">
        <span>{t('wallet.demoAddress')}</span>
        <CopyableSensitiveIdentifier value={ACTIVE_DEMO_ADDRESS} t={t} />
      </div>}
      <input
        class="text-field mono"
        id="recipient"
        maxLength={116}
        value={recipient}
        onInput={(event) => {
          setRecipientTouched(true);
          onRecipientChange((event.currentTarget as HTMLInputElement).value);
        }}
        placeholder={t('wallet.recipientFormatPending')}
      />
      <label class="field-label" for="amount">{t('wallet.amount')}</label>
      <div class="amount-field">
        <input
          id="amount"
          type="text"
          inputMode="numeric"
          value={amountText}
          onInput={(event) => {
            setAmountTouched(true);
            setAmountText((event.currentTarget as HTMLInputElement).value);
          }}
          placeholder="0"
        />
        <span>ZSAT</span>
      </div>
      <PrivacyPaymentSelector
        mode={selectedMode}
        voucherCount={voucherCount}
        fullPrivacyVoucherCount={voucherDebit}
        fullPrivacyEnabled={!isNodeDataSource || isPrivacyPaymentModeAvailable('TRANSFER', ACTIVE_NETWORK, 'full')}
        simulationEnabled={transactionsEnabled}
        choiceRequired={privacyChoiceRequired}
        t={t}
        onChange={(mode) => {
          setPrivacyPreference(mode);
          setRelayError(null);
          setVoucherShortfall(null);
        }}
        onBuyVouchers={onBuyVouchers}
      />
      {relayError && <p class="inline-result" role="alert">
        {t('wallet.fullPrivacyUnavailableThisTime')} ({relayError}):
        {' '}{t(getWalletErrorMessageKey(relayError) ?? 'errors.relayUnknown', getWalletErrorMessageValues(relayError))}
      </p>}
      {voucherShortfall !== null && <div class="privacy-payment-choice" role="group">
        <p class="inline-result" role="status">
          {t('wallet.fullPrivacyVoucherShortfall', { count: voucherShortfall.toString() })}
        </p>
        <button class="button button-quiet" type="button" onClick={onBuyVouchers}>
          {t('wallet.buyVouchers')}
        </button>
        <button class="button button-quiet" type="button" onClick={() => {
          setPrivacyPreference('semi');
          setVoucherShortfall(null);
        }}>{t('wallet.useSemiPrivacyInstead')}</button>
      </div>}
      <div class="transfer-fee-preview">
        <span>{t('transaction.networkFee')}</span>
        <strong class="mono">{estimatedTransferFeeSats === null
          ? t('transaction.feeEstimatePending')
          : `${formatSats(estimatedTransferFeeSats, locale)} sats`}</strong>
      </div>
      {recipientTouched && !recipient.trim() && <p class="inline-result" role="status">
        {t('wallet.recipientRequired')}
      </p>}
      {recipientTouched && !!recipient.trim() && recipientError !== null && <p class="inline-result" role="alert">
        {t(recipientError === 'ADDRESS_INVALID'
          ? 'wallet.recipientInvalid'
          : `wallet.${recipientError}`)}
      </p>}
      {amountTouched && selectedAmount === null && <p class="inline-result" role="alert">
        {t('wallet.invalidTransferAmount')}
      </p>}
      {balanceShortfall > 0n && <p class="inline-result" role="alert">
        {t('wallet.balanceShortfall', { amount: formatSats(balanceShortfall, locale) })}
      </p>}
      {transferUnavailable && <p class="inline-result" role="status">
        {t('transaction.transferFeeUnavailable')}
      </p>}
      {regtestConnected && <p class="inline-result" role="status">
        {t('wallet.claimRequiredForTransfer')}
      </p>}
      <button class="button button-primary button-wide" type="submit" disabled={!canBuildTransfer || proof || quoting}>
        {t(isNodeDataSource && selectedMode === 'semi' ? 'wallet.transferSignAndSend' : 'wallet.review')}
        <span aria-hidden="true">↗</span>
      </button>
    </form>
    {simulationEnabled && !isNodeDataSource && <p class="demo-note">
      <LineTailText text={t('wallet.demoWarning')} locale={locale} />
    </p>}
    {proof && <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label={t('wallet.proof')}>
      <div class="proof-dialog">
        <span class="proof-mark"><i /></span>
        <h2>{t('wallet.proof')}</h2>
        <p><LineTailText text={t('wallet.proofHint')} locale={locale} /></p>
      </div>
    </div>}
  </section>;
}
