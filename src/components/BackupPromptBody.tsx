import { useEffect, useRef, useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import { abandonBackupPrompt, answerBackupPrompt, type BackupPromptRequest } from '../wallet/backup-prompt-state';

// The backup prompt's dialog. It loads when the prompt is first raised (BackupPromptDialog), not with the first screen.

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), '
  + 'textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// Keeps Tab inside the dialog.
function trapTab(event: KeyboardEvent, dialog: HTMLElement | null): void {
  const items = dialog?.querySelectorAll<HTMLElement>(FOCUSABLE);
  if (!items?.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function BackupPromptBody({ request, t }: { request: BackupPromptRequest; t: Translator }) {
  const [ticked, setTicked] = useState(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const checkboxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    checkboxRef.current?.focus();
    // The page behind the dialog cannot be reached by keyboard, pointer or screen reader while it is open.
    const background = Array.from(backdropRef.current?.parentElement?.children ?? [])
      .filter((element): element is HTMLElement => element instanceof HTMLElement && element !== backdropRef.current);
    for (const element of background) {
      element.setAttribute('inert', '');
      element.setAttribute('aria-hidden', 'true');
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') answerBackupPrompt(false);
      else if (event.key === 'Tab') trapTab(event, dialogRef.current);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      for (const element of background) {
        element.removeAttribute('inert');
        element.removeAttribute('aria-hidden');
      }
      previous?.focus();
      abandonBackupPrompt();
    };
  }, []);
  return <div class="modal-backdrop" role="presentation" ref={backdropRef}>
    <section class="transaction-dialog backup-dialog" role="dialog" aria-modal="true" ref={dialogRef}
      aria-labelledby="backup-title" aria-describedby="backup-body">
      <h2 id="backup-title">{t('backup.title')}</h2>
      <p id="backup-body">{t('backup.body')}</p>
      <dl class="backup-wallet">
        <div><dt>{t('backup.wallet')}</dt><dd>{request.walletName}</dd></div>
        <div><dt>{t('backup.addressType')}</dt><dd>{t('backup.taproot')}</dd></div>
        <div><dt>{t('backup.address')}</dt><dd class="mono">{request.address}</dd></div>
      </dl>
      <label class="backup-check">
        <input ref={checkboxRef} type="checkbox" checked={ticked}
          onChange={(event) => setTicked((event.currentTarget as HTMLInputElement).checked)} />
        <span>{t('backup.checkbox')}</span>
      </label>
      <div class="transaction-dialog-actions">
        <button type="button" class="button button-quiet" onClick={() => answerBackupPrompt(false)}>
          {t('backup.cancel')}
        </button>
        <button type="button" class="button button-primary" disabled={!ticked}
          onClick={() => answerBackupPrompt(true)}>{t('backup.continue')}</button>
      </div>
    </section>
  </div>;
}
