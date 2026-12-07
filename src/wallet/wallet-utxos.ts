import { isTaprootScriptHex } from './taproot-address';

// Funding inputs and the carrier key from a browser wallet extension (nodes mode). The node never learns which
// outputs belong to the wallet: UTXOs come from the extension itself.

// UniSat does not provide confirmation heights; some wallets or test wallets may provide them.
export type ExtensionUtxo = {
  txid: string;
  vout: number;
  satoshis: number;
  scriptPk: string;
  address?: string;
  height?: number;
};

export type FundingUtxo = {
  txid: string;
  index: number;
  scriptHex: string;
  amountSats: string;
  witnessUtxo: { scriptHex: string; amountSats: string };
  address: string;
  confirmedHeight?: number;
};

// The validator's builders take a wallet output without the address the wallet reports it under.
export function builderUtxo({ address: _address, ...utxo }: FundingUtxo) {
  return utxo;
}

const TXID_PATTERN = /^[0-9a-f]{64}$/;
const SCRIPT_PATTERN = /^(?:[0-9a-f]{2}){1,10000}$/;

// Outputs the extension reports are checked before any builder sees them; malformed rows and outputs that are not
// Taproot (v1 funds only from the connected Taproot account) are dropped.
export function toFundingUtxos(rows: readonly ExtensionUtxo[], address: string): FundingUtxo[] {
  return rows.flatMap((row) => {
    const txid = String(row.txid).toLowerCase();
    const scriptHex = String(row.scriptPk).toLowerCase();
    if (!TXID_PATTERN.test(txid) || !SCRIPT_PATTERN.test(scriptHex) || !isTaprootScriptHex(scriptHex)
      || !Number.isSafeInteger(row.vout) || row.vout < 0
      || !Number.isSafeInteger(row.satoshis) || row.satoshis <= 0) return [];
    const amountSats = String(row.satoshis);
    return [{
      txid,
      index: row.vout,
      scriptHex,
      amountSats,
      witnessUtxo: { scriptHex, amountSats },
      address: row.address ?? address,
      ...(Number.isSafeInteger(row.height) && row.height! >= 0 ? { confirmedHeight: row.height } : {}),
    }];
  });
}

// The carrier input is signed on the Taproot script path with the account's untweaked x-only key (validator 08w ③).
export function xOnlyPublicKey(publicKeyHex: string): string {
  const key = publicKeyHex.toLowerCase();
  if (/^[0-9a-f]{64}$/.test(key)) return key;
  if (/^0[23][0-9a-f]{64}$/.test(key)) return key.slice(2);
  throw new TypeError('wallet public key must be a 32-byte x-only or 33-byte compressed key');
}
