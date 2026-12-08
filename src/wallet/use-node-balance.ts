import { useEffect, useState } from 'preact/hooks';
import type { ApiBalance, ZsatApi } from '../api/types';
import { isNodeDataSource } from '../api/node-data-source';

// Nodes mode: the balance comes from scanning the nodes' public blocks with this wallet's keys, in this browser.
// Seventeenth review (hung node): each refresh (every 15 s) cleared the balance before reading it again, so with a slow
// or silent node it kept going blank. A refresh now keeps the last balance of the same wallet until the read ends; a
// failed read keeps it too and says so (failed), except when the nodes disagree (NOTE_ROOT_NOT_AGREED: a pause, not
// a failed scan), which withholds it. Nineteenth review L-2: it was kept for as long as the reads kept failing; it is
// now kept for KEPT_BALANCE_MS after the read that gave it, then withheld until a read succeeds.
export const KEPT_BALANCE_MS = 120_000;
export type BalanceRead = {
  address: string; value: ApiBalance | null; failed: boolean; disagree: boolean; readAtMs?: number;
};

export function balanceAfterRead(last: BalanceRead | null, address: string,
  outcome: { value: ApiBalance } | { error: unknown }, nowMs = Date.now()): BalanceRead {
  if ('value' in outcome) return { address, value: outcome.value, failed: false, disagree: false, readAtMs: nowMs };
  const disagree = (outcome.error as { code?: unknown } | null)?.code === 'NOTE_ROOT_NOT_AGREED';
  const keep = !disagree && last?.address === address && last.readAtMs !== undefined
    && nowMs - last.readAtMs < KEPT_BALANCE_MS;
  return { address, failed: true, disagree, value: keep ? last.value : null,
    ...(keep ? { readAtMs: last.readAtMs } : {}) };
}

// loading: no read has ended yet for this wallet.
export function useNodeBalance(api: ZsatApi, walletAddress: string, dataVersion: number) {
  const [read, setRead] = useState<BalanceRead | null>(null);
  useEffect(() => {
    if (!isNodeDataSource || !walletAddress) return;
    let active = true;
    const settle = (outcome: { value: ApiBalance } | { error: unknown }) => {
      if (active) setRead((last) => balanceAfterRead(last, walletAddress, outcome));
    };
    void api.getBalance().then((value) => settle({ value }), (error: unknown) => settle({ error }));
    return () => { active = false; };
  }, [api, walletAddress, dataVersion]);
  const current = read?.address === walletAddress ? read : null;
  return { balance: current?.value ?? null, scanFailed: current?.failed ?? false,
    nodesDisagree: current?.disagree ?? false, loading: current === null };
}
