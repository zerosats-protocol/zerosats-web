import { useEffect, useState } from 'preact/hooks';
import type { ApiBalance, ZsatApi } from '../api/types';
import { isNodeDataSource } from '../api/node-data-source';

// Nodes mode: the balance comes from scanning the nodes' public blocks with this wallet's keys, in this browser.
// Seventeenth review (hung node): each refresh (every 15 s) cleared the balance before reading it again, so with a slow
// or silent node it kept going blank. A refresh now keeps the last balance of the same wallet until the read ends; a
// failed read keeps it too and says so (failed), except when the nodes disagree (NOTE_ROOT_NOT_AGREED: a pause, not
// a failed scan), which withholds it.
export type BalanceRead = { address: string; value: ApiBalance | null; failed: boolean; disagree: boolean };

export function balanceAfterRead(last: BalanceRead | null, address: string,
  outcome: { value: ApiBalance } | { error: unknown }): BalanceRead {
  if ('value' in outcome) return { address, value: outcome.value, failed: false, disagree: false };
  const disagree = (outcome.error as { code?: unknown } | null)?.code === 'NOTE_ROOT_NOT_AGREED';
  return { address, failed: true, disagree,
    value: disagree || last?.address !== address ? null : last.value };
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
