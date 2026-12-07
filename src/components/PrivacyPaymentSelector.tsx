import { isNodeDataSource } from '../api/node-data-source';
import type { Translator } from '../pages/page-types';

export type PrivacyPaymentMode = 'full' | 'semi';

interface PrivacyPaymentSelectorProps {
  mode: PrivacyPaymentMode;
  voucherCount: bigint;
  fullPrivacyVoucherCount: bigint | null;
  fullPrivacyEnabled: boolean;
  simulationEnabled: boolean;
  // Too few vouchers for full privacy: nothing is selected until the holder picks one of the two choices.
  choiceRequired: boolean;
  t: Translator;
  onChange: (mode: PrivacyPaymentMode) => void;
  onBuyVouchers?: () => void;
}

export function PrivacyPaymentSelector(props: PrivacyPaymentSelectorProps) {
  const {
    mode,
    voucherCount,
    fullPrivacyVoucherCount,
    fullPrivacyEnabled,
    simulationEnabled,
    choiceRequired,
    t,
    onChange,
    onBuyVouchers,
  } = props;
  // Before the node's relay quote the count is the validator's estimate; the confirm page shows the quoted count.
  const estimatedCount = fullPrivacyVoucherCount === null
    ? ''
    : t('wallet.approximateCount', { count: fullPrivacyVoucherCount.toString() });
  const canUseFullPrivacy = simulationEnabled && fullPrivacyEnabled && (isNodeDataSource
    || fullPrivacyVoucherCount !== null && voucherCount >= fullPrivacyVoucherCount);

  if (!fullPrivacyEnabled) {
    return <p class="privacy-payment-selector" role="status">{t('wallet.fullPrivacyUnavailable')}</p>;
  }

  return <section class="privacy-payment-selector">
    <h3>{t('wallet.paymentMode')}</h3>
    {!choiceRequired && <p>{mode === 'full' && fullPrivacyVoucherCount !== null
      ? t('wallet.fullPrivacyPayment', {
        count: estimatedCount,
        unit: t(fullPrivacyVoucherCount === 1n
          ? 'wallet.voucherUnitSingular'
          : 'wallet.voucherUnitPlural'),
      })
      : t('wallet.semiPrivacyPayment')}</p>}
    {fullPrivacyEnabled && fullPrivacyVoucherCount === null && simulationEnabled
      && <p class="inline-result" role="status">{t('fees.estimateUnavailable')}</p>}
    {choiceRequired && <div class="privacy-payment-choice" role="group" aria-label={t('wallet.paymentMode')}>
      {fullPrivacyVoucherCount !== null && <p class="inline-result" role="status">
        {t('wallet.fullPrivacyNoVoucher', {
          count: estimatedCount,
          unit: t(fullPrivacyVoucherCount === 1n
            ? 'wallet.voucherUnitSingular'
            : 'wallet.voucherUnitPlural'),
        })}
      </p>}
      {onBuyVouchers && <button class="button button-quiet" type="button" onClick={onBuyVouchers}>
        {t('wallet.buyVouchers')}
      </button>}
      <button class="button button-quiet" type="button" onClick={() => onChange('semi')}>
        {t('wallet.payFeeWithOwnBtc')}
      </button>
    </div>}
    <details class="advanced-privacy-mode">
      <summary>
        <span>{t('wallet.advancedPrivacy')}</span>
        <span class="details-indicator" aria-hidden="true">+</span>
      </summary>
      <fieldset>
        <legend>{t('wallet.paymentMode')}</legend>
        {fullPrivacyEnabled && <label>
          <input
            type="radio"
            name="privacy-payment-mode"
            value="full"
            checked={!choiceRequired && mode === 'full'}
            disabled={!canUseFullPrivacy}
            onChange={() => onChange('full')}
          />
          <span>{t('wallet.fullPrivacy')}</span>
        </label>}
        {fullPrivacyEnabled && !simulationEnabled
          && <p class="demo-note">{t('wallet.fullPrivacyComingSoon')}</p>}
        <label>
          <input
            type="radio"
            name="privacy-payment-mode"
            value="semi"
            checked={!choiceRequired && mode === 'semi'}
            onChange={() => onChange('semi')}
          />
          <span>{t('wallet.semiPrivacy')}</span>
        </label>
      </fieldset>
    </details>
  </section>;
}
