import { useEffect, useState } from 'preact/hooks';
import type { WalletHistoryEntry } from './wallet-history';

export type WalletHistoryState = { entries: WalletHistoryEntry[]; loading: boolean; failed: boolean };

const EMPTY_HISTORY: WalletHistoryState = { entries: [], loading: false, failed: false };

// Reads the connected wallet's history (nodes mode) whenever `refreshKey` changes. The reader is imported on first
// use so the scanner stays out of the entry bundle. Disabled (demo data or no wallet): an empty history.
export function useWalletHistory(enabled: boolean, refreshKey: unknown): WalletHistoryState {
  const [state, setState] = useState<WalletHistoryState>(EMPTY_HISTORY);
  useEffect(() => {
    if (!enabled) {
      setState(EMPTY_HISTORY);
      return;
    }
    let active = true;
    setState((previous) => ({ ...previous, loading: true, failed: false }));
    import('../api/node-wallet-history')
      .then(({ readNodeWalletHistory }) => readNodeWalletHistory())
      .then((entries) => {
        if (active) setState({ entries, loading: false, failed: false });
      })
      .catch(() => {
        // The panel shows a read failure; the next refresh tries again.
        if (active) setState({ entries: [], loading: false, failed: true });
      });
    return () => {
      active = false;
    };
  }, [enabled, refreshKey]);
  return state;
}
