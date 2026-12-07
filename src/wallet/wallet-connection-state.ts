type Listener = (connected: boolean) => void;
export type WalletSession = { kind: 'demo' | 'regtest' | 'extension'; bitcoinAddress: string | null };

let connected = false;
let session: WalletSession | null = null;
const listeners = new Set<Listener>();
let connectionPending = false;
const connectionPendingListeners = new Set<Listener>();

export function isWalletConnectionPending(): boolean {
  return connectionPending;
}

export function setWalletConnectionPending(pending: boolean): void {
  if (connectionPending === pending) return;
  connectionPending = pending;
  connectionPendingListeners.forEach((listener) => listener(pending));
}

export function isWalletConnected(): boolean {
  return connected;
}

export function setWalletConnected(nextConnected: boolean): void {
  if (!nextConnected) session = null;
  if (connected === nextConnected) return;
  connected = nextConnected;
  listeners.forEach((listener) => listener(connected));
}

export function getWalletSession(): WalletSession | null {
  return session;
}

export function setWalletSession(nextSession: WalletSession): void {
  session = nextSession;
  connected = true;
  listeners.forEach((listener) => listener(true));
}

export function subscribeToWalletConnection(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Subscribe before reading: a change between render and effect setup must be replayed.
export function subscribeWithCurrentValue<T>(
  read: () => T,
  subscribe: (listener: () => void) => () => void,
  onChange: (value: T) => void,
  onCurrent: (value: T) => void = onChange,
): () => void {
  const unsubscribe = subscribe(() => onChange(read()));
  onCurrent(read());
  return unsubscribe;
}

export function subscribeToCurrentWalletConnection(listener: Listener): () => void {
  return subscribeWithCurrentValue(isWalletConnected, subscribeToWalletConnection, listener);
}

export function subscribeToCurrentWalletConnectionPending(listener: Listener): () => void {
  return subscribeWithCurrentValue(isWalletConnectionPending,
    (subscriber) => {
      connectionPendingListeners.add(subscriber);
      return () => connectionPendingListeners.delete(subscriber);
    }, listener);
}

export function subscribeToCurrentWalletValue<T>(
  read: () => T,
  onChange: (value: T) => void,
  onCurrent?: (value: T) => void,
): () => void {
  return subscribeWithCurrentValue(read, subscribeToWalletConnection, onChange, onCurrent);
}
