import { discoverWallets, WalletNetworkSwitchError, type WalletAdapter } from './adapters';
import { chooseWalletConnection } from './connection-selection';
import { clearActiveDerivedWallet, connectAndDeriveWallet, readSigningAccount } from './key-derivation';
import { getWalletErrorMessageKey } from './error-message-key';
import {
  getWalletSession, isWalletConnectionPending, setWalletConnected, setWalletConnectionPending, setWalletSession,
} from './wallet-connection-state';
import { isTaprootAddress, TAPROOT_ADDRESS_PREFIX } from './taproot-address';
import { expectedSigningOrigins, isAllowedSigningOrigin } from '../node/official-origin';
import { clearNodeWallet, setNodeWallet } from './node-wallet';
import { ACTIVE_NETWORK } from '../node/network';
import { BITCOIN_CHAIN } from '../node/network-kind';
import { isNodeDataSource } from '../api/node-data-source';
import type { RegtestStatus } from './regtest-client';
import { scheduleWalletBrowserPrefetch } from './wallet-browser-loader';
import { resumePresignDelivery } from './resume-presign-delivery';
import { hasBackupAcknowledgement, recordBackupAcknowledgement } from './backup-ack';
import { requestBackupAcknowledgement, walletDisplayName } from './backup-prompt-state';

type ConnectOptions = {
  isDev: boolean;
  isDemoBuild: boolean;
  connectRegtest: () => Promise<RegtestStatus>;
};

// An empty messageKey means a silent no-op: another connection attempt is already in progress.
type ConnectResult = { ok: true; kind: 'demo' | 'regtest' | 'extension' } |
  { ok: false; messageKey: string; values?: Record<string, string> };

let connectedAdapter: WalletAdapter | null = null;
let stopAccountWatch: (() => void) | null = null;

export function disconnectWallet(): void {
  stopAccountWatch?.();
  stopAccountWatch = null;
  connectedAdapter = null;
  clearActiveDerivedWallet();
  clearNodeWallet();
  setWalletConnected(false);
}

export function getConnectedWalletAdapter(): WalletAdapter | null {
  return getWalletSession()?.kind === 'extension' ? connectedAdapter : null;
}

export async function connectWallet(options: ConnectOptions): Promise<ConnectResult> {
  const current = getWalletSession();
  if (current) return { ok: true, kind: current.kind };
  // A second call would replace the first one's prompt and make it report a cancellation the user did not choose.
  if (isWalletConnectionPending()) return { ok: false, messageKey: '' };
  setWalletConnectionPending(true);
  try {
    return await connectWalletPending(options);
  } finally {
    setWalletConnectionPending(false);
  }
}

async function connectWalletPending(options: ConnectOptions): Promise<ConnectResult> {
  stopAccountWatch?.();
  stopAccountWatch = null;
  connectedAdapter = null;
  const selection = await chooseWalletConnection({
    isDev: options.isDev,
    isDemoBuild: options.isDemoBuild,
    connectRegtest: options.connectRegtest,
  });
  if (selection.kind === 'regtest') {
    setWalletSession({ kind: 'regtest', bitcoinAddress: selection.status.address });
    scheduleWalletBrowserPrefetch();
    return { ok: true, kind: 'regtest' };
  }
  if (selection.kind === 'demo') {
    setWalletSession({ kind: 'demo', bitcoinAddress: null });
    scheduleWalletBrowserPrefetch();
    return { ok: true, kind: 'demo' };
  }
  const adapter = discoverWallets(ACTIVE_NETWORK)[0];
  if (!adapter) return { ok: false, messageKey: 'wallet.extensionNotFound' };
  try {
    await adapter.ensureNetwork?.(ACTIVE_NETWORK);
    if (!isAllowedSigningOrigin(location.origin, ACTIVE_NETWORK)) {
      return {
        ok: false,
        messageKey: 'wallet.officialOriginRequired',
        values: {
          origin: location.origin,
          expected: expectedSigningOrigins(ACTIVE_NETWORK).join(', ') || 'this computer or local network',
        },
      };
    }
    const account = await adapter.connect();
    if (!isTaprootAddress(account.address, ACTIVE_NETWORK)) {
      return {
        ok: false,
        messageKey: 'wallet.taprootRequired',
        values: { prefix: TAPROOT_ADDRESS_PREFIX[ACTIVE_NETWORK] },
      };
    }
    if (!adapter.signMessage) return { ok: false, messageKey: 'wallet.signatureUnavailable' };
    if (!hasBackupAcknowledgement(ACTIVE_NETWORK, account.address)) {
      const acknowledged = await requestBackupAcknowledgement({
        walletName: walletDisplayName(adapter.id), address: account.address,
      });
      // The dialog did not load: it says so itself, and "declined" would contradict it.
      if (acknowledged === 'unavailable') return { ok: false, messageKey: '' };
      // Without the tick nothing is derived or used, and the prompt returns next time.
      if (!acknowledged) return { ok: false, messageKey: 'wallet.backupDeclined' };
      recordBackupAcknowledgement(ACTIVE_NETWORK, account.address);
    }
    const derived = await connectAndDeriveWallet({
      origin: location.origin,
      network: ACTIVE_NETWORK,
      signMessage: (message, _algorithm) => adapter.signMessage!(message),
      account: await readSigningAccount(adapter, account.address),
    });
    if ('errorCode' in derived) {
      return {
        ok: false,
        messageKey: getWalletErrorMessageKey(derived.errorCode) ?? 'wallet.signatureFailed',
        ...(derived.errorCode === 'UNOFFICIAL_ORIGIN' ? { values: {
          origin: location.origin,
          expected: expectedSigningOrigins(ACTIVE_NETWORK).join(', ') || 'this computer or local network',
        } } : {}),
      };
    }
    // Signet only: this wallet would be refused on mainnet. The code names no key or address.
    if (derived.accountWarning) console.warn(`Wallet account check: ${derived.accountWarning}`);
    if (isNodeDataSource) await setNodeWallet(adapter, account.address);
    connectedAdapter = adapter;
    setWalletSession({ kind: 'extension', bitcoinAddress: account.address });
    scheduleWalletBrowserPrefetch();
    // A failure leaves the queue for the market page, which retries and shows a notice.
    void resumePresignDelivery().catch(() => undefined);
    stopAccountWatch = adapter.watchAccountChanges?.((address) => {
      if (address !== null && address.toLowerCase() !== account.address.toLowerCase()) disconnectWallet();
    }) ?? null;
    return { ok: true, kind: 'extension' };
  } catch (error) {
    clearActiveDerivedWallet();
    if (error instanceof WalletNetworkSwitchError) {
      // The wallet is asked for a Bitcoin chain: signet for the rehearsal.
      return { ok: false, messageKey: 'wallet.switchNetworkRequired',
        values: { network: BITCOIN_CHAIN[ACTIVE_NETWORK] } };
    }
    return { ok: false, messageKey: 'wallet.connectFailed' };
  }
}
