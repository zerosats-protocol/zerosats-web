// Wallet-side safety choice, not a consensus parameter: clear in-memory derived keys after 30 idle minutes.
export const WALLET_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export function isWalletSessionIdle(lastActivityMs: number, nowMs: number): boolean {
  return nowMs - lastActivityMs >= WALLET_IDLE_TIMEOUT_MS;
}

export function monitorWalletSessionIdle(onIdle: () => void, now: () => number = Date.now): () => void {
  let lastActivityMs = now();
  let hiddenSinceMs: number | null = document.visibilityState === 'hidden' ? lastActivityMs : null;
  let active = true;
  const check = () => {
    if (!active) return;
    if (!isWalletSessionIdle(lastActivityMs, now())
      && (hiddenSinceMs === null || !isWalletSessionIdle(hiddenSinceMs, now()))) return;
    active = false;
    onIdle();
  };
  const recordActivity = () => {
    check();
    if (active && document.visibilityState === 'visible') lastActivityMs = now();
  };
  const onVisibilityChange = () => {
    check();
    if (!active) return;
    if (document.visibilityState === 'hidden') hiddenSinceMs = now();
    else hiddenSinceMs = null;
  };
  for (const event of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(event, recordActivity);
  document.addEventListener('visibilitychange', onVisibilityChange);
  const interval = window.setInterval(check, 60_000);
  return () => {
    active = false;
    for (const event of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(event, recordActivity);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.clearInterval(interval);
  };
}
