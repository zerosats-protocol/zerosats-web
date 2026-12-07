import type { Translator } from '../pages/page-types';
import type { ReferralBindingResult } from './referral-binding';
import { ReferralCodeField } from '../components/ReferralCodeField';

export function shouldKeepReferralFieldOpen(currentOpen: boolean, code: string): boolean {
  return currentOpen || Boolean(code.trim());
}

export function MintReferralNotices(props: {
  status: ReferralBindingResult;
  ownCode: boolean;
  t: Translator;
}) {
  return <>
    {props.status === 'other-referrer' && <p class="market-note" role="status">
      {props.t('referral.boundOtherMint')}
    </p>}
    {props.ownCode && <p class="market-note" role="status">{props.t('referral.ownCode')}</p>}
  </>;
}

export function MintReferralField(props: {
  t: Translator;
  code: string;
  open: boolean;
  onInput: (value: string) => void;
  error?: string;
}) {
  return <ReferralCodeField t={props.t} value={props.code} open={props.open} onInput={props.onInput}
    error={props.error} />;
}
