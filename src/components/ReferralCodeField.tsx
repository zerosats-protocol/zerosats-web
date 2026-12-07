import type { Translator } from '../pages/page-types';

export function ReferralCodeField({ t, onInput, onOpenChange, error, value = '', open = false }: {
  t: Translator;
  onInput?: (value: string) => void;
  // The native toggle opens or closes the field; reporting it keeps the parent's state in step with the element.
  onOpenChange?: (open: boolean) => void;
  error?: string;
  value?: string;
  open?: boolean;
}) {
  return <details class="referral-code-input" open={open}
    onToggle={(event) => onOpenChange?.((event.currentTarget as HTMLDetailsElement).open)}>
    <summary>{t('referral.codeOptional')}</summary>
    <label class="field-label" for="referral-code">{t('referral.codeLabel')}</label>
    <input
      id="referral-code"
      type="text"
      autoComplete="off"
      value={value}
      onInput={(event) => onInput?.((event.currentTarget as HTMLInputElement).value)}
    />
    {error && <p class="field-error" role="alert">{error}</p>}
  </details>;
}
