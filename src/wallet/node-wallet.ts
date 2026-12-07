// The browser wallet extension a nodes-mode page connected and the account it signs with: funding comes from the
// extension, the carrier input is signed on the Taproot script path with the account's untweaked key.
import type { WalletAdapter } from './adapters';
import type { SigningAccount } from './signing-plan';
import { xOnlyPublicKey } from './wallet-utxos';

let connected: { adapter: WalletAdapter; account: SigningAccount } | null = null;

export async function setNodeWallet(adapter: WalletAdapter, address: string) {
  if (!adapter.publicKey) throw new Error('This wallet does not share its public key.');
  const publicKeyHex = (await adapter.publicKey()).toLowerCase();
  connected = { adapter, account: { address, publicKeyHex, xOnlyPublicKeyHex: xOnlyPublicKey(publicKeyHex) } };
}

// The connection outlives the wallet page: returning to it (in-app navigation) shows the wallet still connected.
export function getNodeWallet() {
  return connected;
}

export function clearNodeWallet(): void {
  connected = null;
}
