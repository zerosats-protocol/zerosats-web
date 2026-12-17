import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { BITCOIN_CHAIN, type BitcoinChain } from '../node/network-kind';

const TXID_PATTERN = /^[0-9a-f]{64}$/;
const EXPLORER_TX_BASE: Record<BitcoinChain, string | null> = {
  mainnet: 'https://mempool.space/tx/',
  signet: 'https://mempool.space/signet/tx/',
  // A local regtest chain has no public explorer.
  regtest: null,
};

// The public explorer page for a transaction, or null for regtest or anything that is not a 64-character lowercase
// hex txid (the id goes into the URL, so it is checked first).
export function explorerTxUrl(txid: string, network: ZsatNetwork): string | null {
  const base = EXPLORER_TX_BASE[BITCOIN_CHAIN[network]];
  if (base === null || !TXID_PATTERN.test(txid)) return null;
  return `${base}${txid}`;
}

// A mainnet or signet Taproot address, lowercase bech32m (bc1p/tb1p followed by data characters only).
const ADDRESS_PATTERN = /^(?:bc|tb)1p[02-9ac-hj-np-z]{58}$/;
const EXPLORER_ADDRESS_BASE: Record<BitcoinChain, string | null> = {
  mainnet: 'https://mempool.space/address/',
  signet: 'https://mempool.space/signet/address/',
  regtest: null,
};

// The public explorer page for a Taproot address, or null for regtest or anything that is not one (the address goes
// into the URL, so it is checked first).
export function explorerAddressUrl(address: string, network: ZsatNetwork): string | null {
  const base = EXPLORER_ADDRESS_BASE[BITCOIN_CHAIN[network]];
  if (base === null || !ADDRESS_PATTERN.test(address)) return null;
  return `${base}${address}`;
}
