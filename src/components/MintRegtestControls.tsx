import type { PreparedSigning } from '../wallet/psbt-confirmation';
import type { RegtestStatus } from '../wallet/regtest-client';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { PsbtOutputConfirmation } from './PsbtOutputConfirmation';

export function MintRegtestControls(props: {
  t: Translator;
  locale: Locale;
  regtest: RegtestStatus | null;
  busy: boolean;
  notice: string;
  txid: string;
  units: number;
  shareAmount: string;
  prepared: PreparedSigning[] | null;
  onMint: () => void;
  onSign: () => void;
}) {
  return <>
    {import.meta.env.DEV && <button class="button button-quiet button-wide"
      disabled={props.busy || !!props.regtest?.mint} onClick={props.onMint}>
      {props.busy ? props.t('regtest.working') : props.regtest?.mint
        ? props.t('regtest.mintDone') : props.t('regtest.connectAndMint')}
      <span aria-hidden="true">↗</span>
    </button>}
    {import.meta.env.DEV && props.prepared && <section aria-label="MINT transaction confirmation">
      <h2>{props.t('mint.reviewSummary', { count: props.units, amount: props.shareAmount })}</h2>
      {props.prepared.map((prepared) => <PsbtOutputConfirmation prepared={prepared}
        locale={props.locale} t={props.t} />)}
      <button class="button button-primary button-wide" disabled={props.busy} onClick={props.onSign}>
        {props.busy ? props.t('regtest.working') : props.t('mint.submit')}
      </button>
    </section>}
    {props.notice && <p class="inline-result sensitive-identifier" role="status"
      title={props.txid || undefined} aria-label={props.txid ? `${props.notice} ${props.txid}` : undefined}>
      {props.notice}
    </p>}
  </>;
}
