// The backup prompt is asked from the connect flow and answered by a dialog mounted in the app shell.
export interface BackupPromptRequest {
  walletName: string;
  address: string;
}

type Listener = (request: BackupPromptRequest | null) => void;

// 'unavailable': the dialog could not be shown (its code did not load), so the wallet was neither confirmed nor
// declined; the dialog says why (BackupPromptDialog), and the connect step adds nothing.
export type BackupAnswer = boolean | 'unavailable';
let active: { request: BackupPromptRequest; resolve: (answer: BackupAnswer) => void } | null = null;
const listeners = new Set<Listener>();

function publish(): void {
  for (const listener of listeners) listener(active?.request ?? null);
}

export function requestBackupAcknowledgement(request: BackupPromptRequest): Promise<BackupAnswer> {
  active?.resolve(false);
  return new Promise<BackupAnswer>((resolve) => {
    active = { request, resolve };
    publish();
  });
}

export function answerBackupPrompt(answer: BackupAnswer): void {
  const current = active;
  active = null;
  publish();
  current?.resolve(answer);
}

// The dialog's code could not load (round 4 of the Fable review, 2026-11-25).
export function failBackupPrompt(): void {
  answerBackupPrompt('unavailable');
}

// The dialog calls this when it unmounts, so a prompt that disappears never leaves the connect flow waiting.
export function abandonBackupPrompt(): void {
  answerBackupPrompt(false);
}

export function subscribeToBackupPrompt(listener: Listener): () => void {
  listeners.add(listener);
  listener(active?.request ?? null);
  return () => { listeners.delete(listener); };
}

export function walletDisplayName(id: string): string {
  return id === 'okx' ? 'OKX Wallet' : id === 'unisat' ? 'UniSat' : id;
}
