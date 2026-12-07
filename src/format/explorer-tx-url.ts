import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

const TXID_PATTERN = /^[0-9a-f]{64}$/;
const EXPLORER_TX_BASE: Record<ZsatNetwork, string | null> = {
  mainnet: 'https://mempool.space/tx/',
  signet: 'https://mempool.space/signet/tx/',
  // A local regtest chain has no public explorer.
  regtest: null,
};

// The public explorer page for a transaction, or null for regtest or anything that is not a 64-character lowercase
// hex txid (the id goes into the URL, so it is checked first).
export function explorerTxUrl(txid: string, network: ZsatNetwork): string | null {
  const base = EXPLORER_TX_BASE[network];
  if (base === null || !TXID_PATTERN.test(txid)) return null;
  return `${base}${txid}`;
}
