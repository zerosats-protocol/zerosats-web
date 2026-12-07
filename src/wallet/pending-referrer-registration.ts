export type PendingReferrerRegistration = {
  ownerPk: string;
  scriptHex: string;
  txid: string;
};

const pendingByOwner = new Map<string, PendingReferrerRegistration>();
const listeners = new Set<() => void>();

export function getPendingReferrerRegistration(ownerPk: string): PendingReferrerRegistration | null {
  return pendingByOwner.get(ownerPk) ?? null;
}

export function setPendingReferrerRegistration(pending: PendingReferrerRegistration): void {
  pendingByOwner.set(pending.ownerPk, pending);
  listeners.forEach((listener) => listener());
}

export function clearPendingReferrerRegistration(ownerPk: string): void {
  if (!pendingByOwner.delete(ownerPk)) return;
  listeners.forEach((listener) => listener());
}

export function subscribeToPendingReferrerRegistration(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
