import { useEffect, useState } from 'preact/hooks';
import { withTimeout } from '../with-timeout';

type PanelModule = typeof import('./WalletAccountPanel');

// The wallet panel's contents are outside the first page load: only a connected wallet shows them. They are fetched as
// soon as a wallet is connected, so the panel is usually there when it is opened, and again on opening if that failed.
// A request that neither answers nor fails counts as failed after LOAD_TIMEOUT_MS.
const LOAD_TIMEOUT_MS = 15_000;
let panelModule: Promise<PanelModule> | null = null;
export function loadWalletAccountPanel(
  load: () => Promise<PanelModule> = () => import('./WalletAccountPanel'),
): Promise<PanelModule> {
  panelModule ??= withTimeout(load(), LOAD_TIMEOUT_MS, 'the wallet panel did not load in time')
    .catch((error: unknown) => {
      panelModule = null;
      throw error;
    });
  return panelModule;
}

export function useWalletAccountPanel(connected: boolean, open: boolean) {
  const [Panel, setPanel] = useState<PanelModule['WalletAccountPanel'] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!connected || Panel !== null) return;
    let active = true;
    setFailed(false);
    loadWalletAccountPanel().then((module) => {
      if (active) setPanel(() => module.WalletAccountPanel);
    }, () => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [connected, open, Panel]);
  return { Panel, failed };
}
