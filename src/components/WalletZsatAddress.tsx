import type { Translator } from '../pages/page-types';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { isNodeDataSource } from '../api/node-data-source';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { CopyTextButton } from './CopyTextButton';

export interface WalletZsatAddressView {
  label: string;
  address: string;
  shortenedAddress: string;
}

export function createWalletZsatAddressView(address: string | undefined, t: Translator): WalletZsatAddressView | null {
  if (!address) return null;
  return {
    label: t('wallet.myZsatAddress'),
    address,
    shortenedAddress: formatSensitiveIdentifier(address),
  };
}

export function WalletZsatAddress({ t }: { t: Translator }) {
  const view = createWalletZsatAddressView(
    isNodeDataSource ? getActiveDerivedWallet()?.address : undefined,
    t,
  );
  if (!view) return null;

  return <div class="wallet-zsat-address">
    <span>{view.label}</span>
    <code class="sensitive-identifier" title={view.address} aria-label={view.address}>
      {view.shortenedAddress}
    </code>
    <CopyTextButton value={view.address} t={t} />
  </div>;
}
