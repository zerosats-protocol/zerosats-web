let pendingReconnect = false;
const reconnectListeners = new Set<() => void>();

export function requestWalletReconnect(): void {
  pendingReconnect = true;
  if (reconnectListeners.size === 0) return;
  pendingReconnect = false;
  for (const listener of reconnectListeners) listener();
}

export function subscribeToWalletReconnect(listener: () => void): () => void {
  reconnectListeners.add(listener);
  if (pendingReconnect) requestWalletReconnect();
  return () => {
    reconnectListeners.delete(listener);
  };
}
