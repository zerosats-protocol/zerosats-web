import { useEffect, useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import { copyText } from '../format/copy-text';

export function CopyTextButton({ value, t, copyFailedKey = 'wallet.addressCopyFailed' }: {
  value: string;
  t: Translator;
  copyFailedKey?: string;
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status !== 'copied') return;
    const timeout = window.setTimeout(() => setStatus('idle'), 2_000);
    return () => window.clearTimeout(timeout);
  }, [status]);
  const copyValue = async () => {
    setStatus(await copyText(value) ? 'copied' : 'failed');
  };

  return <>
    <button class="identifier-copy-button" type="button" onClick={() => void copyValue()}>
      {status === 'copied' ? t('common.copied') : t('common.copy')}
    </button>
    {status === 'failed' && <>
      <span role="status">{t(copyFailedKey)}</span>
      <input class="identifier-copy-fallback" type="text" value={value} readOnly
        aria-label={t('wallet.manualCopyText')} onFocus={(event) => event.currentTarget.select()} />
    </>}
  </>;
}
