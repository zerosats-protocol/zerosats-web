import type { RegtestStatus } from './regtest-client';

type WalletConnectionSelection =
  | { kind: 'regtest'; status: RegtestStatus }
  | { kind: 'demo'; address: 'demo-wallet-1' }
  | { kind: 'extension' };

type WalletConnectionOptions = {
  isDev: boolean;
  isDemoBuild: boolean;
  connectRegtest: () => Promise<RegtestStatus>;
};

export async function chooseWalletConnection(
  options: WalletConnectionOptions,
): Promise<WalletConnectionSelection> {
  if (options.isDev) {
    try {
      const status = await options.connectRegtest();
      if (status.connected && status.address) return { kind: 'regtest', status };
    } catch {
      return selectDemoOrExtension(options.isDemoBuild);
    }
  }

  return selectDemoOrExtension(options.isDemoBuild);
}

function selectDemoOrExtension(isDemoBuild: boolean): WalletConnectionSelection {
  return isDemoBuild
    ? { kind: 'demo', address: 'demo-wallet-1' }
    : { kind: 'extension' };
}
