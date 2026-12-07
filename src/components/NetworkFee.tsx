import { estimateNetworkFee, type FeeParameters, type FeeTransaction } from '../fees/network-fee';
import type { NodeSnapshot } from '../node/snapshot-types';
import type { Translator } from '../pages/page-types';

export function NetworkFee({
  snapshot,
  t,
  type,
  params,
  locale,
  prefix = '',
  feeRateOverrideSatPerVb,
  feePayer = 'wallet',
}: {
  snapshot: NodeSnapshot;
  t: Translator;
  type: FeeTransaction;
  params: FeeParameters;
  locale: string;
  prefix?: string;
  feeRateOverrideSatPerVb?: number | bigint | null;
  feePayer?: 'node' | 'wallet';
}) {
  const feeRateSatPerVb = feeRateOverrideSatPerVb === undefined
    ? snapshot.feeRateSatPerVb
    : feeRateOverrideSatPerVb === null ? null : Number(feeRateOverrideSatPerVb);
  const feeSats = estimateNetworkFee(type, params, feeRateSatPerVb);
  const estimate = feeSats === null
    ? `${prefix}${t('mint.walletDetermines')}`
    : `${prefix}${t('fees.estimate', {
        amount: feeSats.toLocaleString(locale),
        rate: feeRateSatPerVb?.toLocaleString(locale) ?? '',
        source: feeRateOverrideSatPerVb === undefined && snapshot.feeRateSource === 'regtest'
          ? ` · ${t('fees.regtest')}`
          : '',
      })}`;
  const explanation = t(feePayer === 'node' ? 'fees.nodeEstimate' : 'fees.walletEstimate');

  // The amount stays on one line; the estimate note goes underneath, so narrow columns never wrap the amount.
  return <span class="network-fee-value">
    <strong class="mono">{estimate}</strong>
    <small class="network-fee-explanation">{explanation}</small>
  </span>;
}
