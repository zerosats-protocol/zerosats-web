import type { PreparedSigning } from '../wallet/psbt-confirmation';
import type { Translator } from '../pages/page-types';

export function PsbtOutputConfirmation(props: {
  prepared: PreparedSigning;
  locale: string;
  t: Translator;
}) {
  const { prepared, locale, t } = props;
  return <>
    <ol class="psbt-output-confirmation">
      {prepared.outputs.map((output) => <li key={output.index} data-role={output.role}>
        <span>{t(`transaction.outputRole.${output.role}`)}</span>
        <span>{output.address ?? output.scriptHex}</span>
        <span>{output.amountSats} sats</span>
        <code>{output.scriptHex}</code>
      </li>)}
    </ol>
    <p class="psbt-fee" data-fee-sats={prepared.feeSats ?? ''}>
      <span>{t('fees.networkFee')}</span>{' '}
      <strong>{prepared.feeSats === null
        ? t('fees.estimateUnavailable')
        : `${BigInt(prepared.feeSats).toLocaleString(locale)} sats`}</strong>
    </p>
  </>;
}
