import { regtestApiUrl } from './regtest-client';
import type { ZsatNetwork } from '../node/network';
import { BITCOIN_CHAIN } from '../node/network-kind';
import { toFundingUtxos, xOnlyPublicKey, type ExtensionUtxo, type FundingUtxo } from './wallet-utxos';
import { parseProviderBalance, type BitcoinBalance } from './btc-balance';
import { watchProviderAccountChanges } from './provider-account-watch';
import {
  assertSigningInputs,
  batchSigningInputs,
  base64ToHex,
  extensionSigningInputs,
  hexToBase64,
} from './wallet-signing-format';

export interface WalletAdapter {
  readonly id: 'unisat' | 'okx' | 'regtest';
  connect(): Promise<{ address: string }>;
  accounts?(): Promise<string[] | null>;
  onAccountsChanged?(listener: (accounts: string[]) => void): () => void;
  ensureNetwork?(network: ZsatNetwork): Promise<void>;
  // Nodes mode: the account's spendable outputs and its untweaked x-only key (carrier signing).
  listUtxos?(address: string): Promise<FundingUtxo[]>;
  getBalance?(): Promise<BitcoinBalance>;
  watchAccountChanges?(listener: (address: string | null) => void): () => void;
  xOnlyPublicKey?(): Promise<string>;
  // The account's public key as the extension reports it (33-byte compressed for UniSat and OKX).
  publicKey?(): Promise<string>;
  signMessage?(message: string): Promise<string>;
  signPsbt?(psbtBase64: string, options: PsbtSigningOptions): Promise<string>;
  // One wallet prompt for several PSBTs (LIST: commit, reveal and every anchor presignature), when the extension
  // offers it.
  readonly batchSigning?: boolean;
  signPsbts?(psbtsBase64: string[], options: PsbtSigningOptions[]): Promise<string[]>;
  broadcast?(transaction: string): Promise<string>;
}
export type PsbtSigningInput = {
  index: number;
  address?: string;
  publicKey?: string;
  // From the validator 08w signingPlan; passed to the extension unchanged.
  sighashTypes?: number[];
  disableTweakSigner?: boolean;
};

export type PsbtSigningOptions = {
  toSignInputs: PsbtSigningInput[];
  regtestCarrierInputIndexes?: number[];
};
type WalletPsbtSigningOptions = PsbtSigningOptions & { autoFinalized: false };
// Key derivation needs deterministic ECDSA message signatures (validator 08e1), so the type is always explicit.
type MessageSignatureType = 'ecdsa';

// Largest page the wallet UTXO readers request; a wallet with more outputs funds from the largest ones first.
const UTXO_PAGE_SIZE = 100;

type UnisatApi = {
  requestAccounts(): Promise<string[]>;
  getAccounts?(): Promise<string[]>;
  on?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  off?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  getChain?(): Promise<{ enum: string }>;
  getNetwork?(): Promise<'livenet' | 'testnet'>;
  switchChain?(chain: string): Promise<{ enum: string }>;
  switchNetwork?(network: 'livenet' | 'testnet'): Promise<'livenet' | 'testnet'>;
  getPublicKey?(): Promise<string>;
  getBitcoinUtxos?(cursor: number, size: number): Promise<ExtensionUtxo[]>;
  getBalance?(): Promise<{ confirmed: number; unconfirmed: number; total: number }>;
  removeListener?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  signMessage?(message: string, type: MessageSignatureType): Promise<string>;
  signPsbt?(psbt: string, options: WalletPsbtSigningOptions): Promise<string>;
  signPsbts?(psbts: string[], options: WalletPsbtSigningOptions[]): Promise<string[]>;
  pushPsbt?(psbt: string): Promise<string>;
};

type OkxBitcoinApi = {
  connect(): Promise<{ address: string; publicKey?: string }[]>;
  getAccounts?(): Promise<string[]>;
  on?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  off?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  getPublicKey?(): Promise<string>;
  getBitcoinUtxos?(cursor: number, size: number): Promise<ExtensionUtxo[]>;
  getBalance?(): Promise<{ confirmed: number; unconfirmed: number; total: number }>;
  removeListener?(event: 'accountsChanged', listener: (accounts: string[]) => void): void;
  signMessage?(message: string, type: MessageSignatureType): Promise<string>;
  signPsbt?(psbt: string, options: WalletPsbtSigningOptions): Promise<string>;
  signPsbts?(psbts: string[], options: WalletPsbtSigningOptions[]): Promise<string[]>;
  pushPsbt?(psbt: string): Promise<string>;
};

declare global {
  interface Window {
    unisat?: UnisatApi;
    okxwallet?: { bitcoin?: OkxBitcoinApi; bitcoinSignet?: OkxBitcoinApi };
  }
}

export class UnisatAdapter implements WalletAdapter {
  readonly id = 'unisat' as const;
  constructor(private readonly api: UnisatApi) {}
  async ensureNetwork(network: ZsatNetwork) {
    await ensureUnisatNetwork(this.api, network);
  }
  async connect() {
    const [address] = await this.api.requestAccounts();
    if (!address) throw new Error('No Bitcoin account was returned.');
    return { address };
  }
  async accounts() {
    return typeof this.api.getAccounts === 'function' ? this.api.getAccounts() : null;
  }
  onAccountsChanged(listener: (accounts: string[]) => void) {
    if (!this.api.on || !this.api.off) return () => {};
    const callback = (accounts: string[]) => listener(accounts);
    this.api.on('accountsChanged', callback);
    return () => this.api.off?.('accountsChanged', callback);
  }
  async listUtxos(address: string) {
    if (!this.api.getBitcoinUtxos) throw new Error('This wallet cannot list its Bitcoin outputs.');
    return toFundingUtxos(await this.api.getBitcoinUtxos(0, UTXO_PAGE_SIZE), address);
  }
  async getBalance() {
    if (!this.api.getBalance) throw new Error('This wallet cannot report its Bitcoin balance.');
    return parseProviderBalance(await this.api.getBalance());
  }
  watchAccountChanges(listener: (address: string | null) => void) {
    return watchProviderAccountChanges(this.api, listener);
  }
  async publicKey() {
    if (!this.api.getPublicKey) throw new Error('This wallet does not share its public key.');
    return this.api.getPublicKey();
  }
  async xOnlyPublicKey() {
    return xOnlyPublicKey(await this.publicKey());
  }
  signMessage(message: string) {
    if (!this.api.signMessage) throw new Error('This wallet does not support message signing.');
    return this.api.signMessage(message, 'ecdsa');
  }
  async signPsbt(psbtBase64: string, options: PsbtSigningOptions) {
    if (!this.api.signPsbt) throw new Error('This wallet does not support PSBT signing.');
    const toSignInputs = extensionSigningInputs(options.toSignInputs);
    return hexToBase64(await this.api.signPsbt(base64ToHex(psbtBase64), { toSignInputs, autoFinalized: false }));
  }
  get batchSigning() {
    return typeof this.api.signPsbts === 'function';
  }
  async signPsbts(psbtsBase64: string[], options: PsbtSigningOptions[]) {
    if (!this.api.signPsbts) throw new Error('This wallet does not support signing several PSBTs at once.');
    const signed = await this.api.signPsbts(psbtsBase64.map(base64ToHex), options.map((entry) => ({
      toSignInputs: batchSigningInputs(entry.toSignInputs),
      autoFinalized: false,
    })));
    return signed.map(hexToBase64);
  }
  broadcast(psbtBase64: string) {
    if (!this.api.pushPsbt) throw new Error('This wallet does not support transaction broadcast.');
    return this.api.pushPsbt(base64ToHex(psbtBase64));
  }
}

export class OkxAdapter implements WalletAdapter {
  readonly id = 'okx' as const;
  constructor(private readonly api: OkxBitcoinApi) {}
  async ensureNetwork(_network: ZsatNetwork) {}
  async connect() {
    const [account] = await this.api.connect();
    if (!account?.address) throw new Error('No Bitcoin account was returned.');
    return { address: account.address };
  }
  async accounts() {
    return typeof this.api.getAccounts === 'function' ? this.api.getAccounts() : null;
  }
  onAccountsChanged(listener: (accounts: string[]) => void) {
    if (!this.api.on || !this.api.off) return () => {};
    const callback = (accounts: string[]) => listener(accounts);
    this.api.on('accountsChanged', callback);
    return () => this.api.off?.('accountsChanged', callback);
  }
  // Whether OKX offers these on every platform is an internal-test check on real wallets.
  async listUtxos(address: string) {
    if (!this.api.getBitcoinUtxos) throw new Error('This wallet cannot list its Bitcoin outputs.');
    return toFundingUtxos(await this.api.getBitcoinUtxos(0, UTXO_PAGE_SIZE), address);
  }
  async getBalance() {
    if (!this.api.getBalance) throw new Error('This wallet cannot report its Bitcoin balance.');
    return parseProviderBalance(await this.api.getBalance());
  }
  watchAccountChanges(listener: (address: string | null) => void) {
    return watchProviderAccountChanges(this.api, listener);
  }
  async publicKey() {
    if (!this.api.getPublicKey) throw new Error('This wallet does not share its public key.');
    return this.api.getPublicKey();
  }
  async xOnlyPublicKey() {
    return xOnlyPublicKey(await this.publicKey());
  }
  signMessage(message: string) {
    if (!this.api.signMessage) throw new Error('This wallet does not support message signing.');
    return this.api.signMessage(message, 'ecdsa');
  }
  async signPsbt(psbtBase64: string, options: PsbtSigningOptions) {
    if (!this.api.signPsbt) throw new Error('This wallet does not support PSBT signing.');
    const toSignInputs = extensionSigningInputs(options.toSignInputs);
    return hexToBase64(await this.api.signPsbt(base64ToHex(psbtBase64), { toSignInputs, autoFinalized: false }));
  }
  get batchSigning() {
    return typeof this.api.signPsbts === 'function';
  }
  async signPsbts(psbtsBase64: string[], options: PsbtSigningOptions[]) {
    if (!this.api.signPsbts) throw new Error('This wallet does not support signing several PSBTs at once.');
    const signed = await this.api.signPsbts(psbtsBase64.map(base64ToHex), options.map((entry) => ({
      toSignInputs: batchSigningInputs(entry.toSignInputs),
      autoFinalized: false,
    })));
    return signed.map(hexToBase64);
  }
  broadcast(psbtBase64: string) {
    if (!this.api.pushPsbt) throw new Error('This wallet does not support transaction broadcast.');
    return this.api.pushPsbt(base64ToHex(psbtBase64));
  }
}

export class RegtestWalletAdapter implements WalletAdapter {
  readonly id = 'regtest' as const;
  async accounts() {
    return null;
  }
  onAccountsChanged() {
    return () => {};
  }

  async connect() {
    const response = await fetch(regtestApiUrl('connect'), { method: 'POST' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Could not connect the regtest wallet.');
    if (!result.address) throw new Error('Regtest wallet returned no address.');
    return { address: result.address as string };
  }

  async signPsbt(psbtBase64: string, options: PsbtSigningOptions) {
    assertSigningInputs(options.toSignInputs, (options.regtestCarrierInputIndexes?.length ?? 0) > 0);
    const response = await fetch(regtestApiUrl('sign'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        psbtBase64,
        toSignInputs: options.toSignInputs,
        carrierInputIndexes: options.regtestCarrierInputIndexes ?? [],
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Regtest wallet signing failed.');
    if (typeof result.psbtBase64 !== 'string') throw new Error('Regtest wallet returned no signed PSBT.');
    return result.psbtBase64;
  }
}

export function discoverWallets(network: ZsatNetwork): WalletAdapter[] {
  const adapters: WalletAdapter[] = [];
  if (import.meta.env.DEV) adapters.push(new RegtestWalletAdapter());
  if (window.unisat) adapters.push(new UnisatAdapter(window.unisat));
  const okxBitcoin = window.okxwallet?.[BITCOIN_CHAIN[network] === 'signet' ? 'bitcoinSignet' : 'bitcoin'];
  if (okxBitcoin) adapters.push(new OkxAdapter(okxBitcoin));
  return adapters;
}

export class WalletNetworkSwitchError extends Error {
  constructor(readonly network: ZsatNetwork) {
    super(`Switch your wallet to ${network} to connect`);
    this.name = 'WalletNetworkSwitchError';
  }
}

async function ensureUnisatNetwork(api: UnisatApi, network: ZsatNetwork): Promise<void> {
  const chainName = BITCOIN_CHAIN[network];
  if (chainName === 'regtest') return;
  const expectedEnum = chainName === 'mainnet' ? 'BITCOIN_MAINNET' : 'BITCOIN_SIGNET';
  try {
    if (typeof api.getChain === 'function') {
      const chain = await api.getChain();
      if (chain.enum === expectedEnum) return;
      if (typeof api.switchChain === 'function') {
        const switched = await api.switchChain(expectedEnum);
        if (switched.enum === expectedEnum) return;
      }
      throw new WalletNetworkSwitchError(network);
    }
    // Older UniSat versions only know "livenet" and "testnet"; their testnet is testnet3, not signet, so a signet app
    // cannot confirm the chain through them and refuses.
    if (chainName === 'mainnet' && typeof api.getNetwork === 'function') {
      if (await api.getNetwork() === 'livenet') return;
      if (typeof api.switchNetwork === 'function' && await api.switchNetwork('livenet') === 'livenet') return;
    }
  } catch (error) {
    if (error instanceof WalletNetworkSwitchError) throw error;
    throw new WalletNetworkSwitchError(network);
  }
  throw new WalletNetworkSwitchError(network);
}
