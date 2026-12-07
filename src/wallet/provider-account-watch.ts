type AccountEvents = {
  on?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  removeListener?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
};

export function watchProviderAccountChanges(
  api: AccountEvents,
  listener: (address: string | null) => void,
): () => void {
  const handler = (accounts: string[]) => listener(accounts[0] ?? null);
  api.on?.('accountsChanged', handler);
  return () => api.removeListener?.('accountsChanged', handler);
}
