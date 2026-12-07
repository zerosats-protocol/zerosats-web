import { useEffect, useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import { failBackupPrompt, subscribeToBackupPrompt, type BackupPromptRequest } from '../wallet/backup-prompt-state';
import { withTimeout } from '../with-timeout';

type BodyModule = typeof import('./BackupPromptBody');

// The dialog's body is its own chunk, out of the entry (CTO 2026-11-25). It is fetched shortly after the page starts,
// so it is there when a wallet connects, and fetched again if that failed. When it cannot load when the prompt is
// raised (offline, or files of an older deployment gone), the prompt ends as unavailable, so the connect flow stops
// instead of waiting forever, and the page says why (L3, Fable review round 3, 2026-11-25).
// A request that neither answers nor fails counts as failed after LOAD_TIMEOUT_MS (round 4 of the Fable review).
const LOAD_TIMEOUT_MS = 15_000;
let bodyModule: Promise<BodyModule> | null = null;
export function loadBackupPromptBody(): Promise<BodyModule> {
  bodyModule ??= withTimeout(import('./BackupPromptBody'), LOAD_TIMEOUT_MS, 'the backup prompt did not load in time')
    .catch((error: unknown) => {
      bodyModule = null;
      throw error;
    });
  return bodyModule;
}

const PRELOAD_AFTER_MS = 3_000;

export function BackupPromptDialog({ t }: { t: Translator }) {
  const [request, setRequest] = useState<BackupPromptRequest | null>(null);
  const [body, setBody] = useState<BodyModule['BackupPromptBody'] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => subscribeToBackupPrompt(setRequest), []);
  useEffect(() => {
    const timer = setTimeout(() => void loadBackupPromptBody().catch(() => undefined), PRELOAD_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (request === null || body !== null) return;
    let active = true;
    setLoadFailed(false);
    loadBackupPromptBody().then((module) => {
      if (active) setBody(() => module.BackupPromptBody);
    }, () => {
      if (!active) return;
      setLoadFailed(true);
      failBackupPrompt();
    });
    return () => {
      active = false;
    };
  }, [request, body]);
  if (request !== null && body !== null) {
    const Body = body;
    return <Body request={request} t={t} />;
  }
  return loadFailed ? <p class="inline-result error" role="alert">{t('backup.loadFailed')}</p> : null;
}
