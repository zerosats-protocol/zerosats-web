// Funding UTXO selection and fee rate for the regtest dev wallet, shared by every transaction builder.
import { validator } from './regtest-paths';

type UnspentRow = {
  txid: string;
  vout: number;
  address?: string;
  scriptPubKey?: string;
  amount: number;
  confirmations: number;
  spendable: boolean;
  solvable: boolean;
};

export type FundingUtxo = {
  txid: string;
  index: number;
  scriptHex: string;
  amountSats: string;
  witnessUtxo: { scriptHex: string; amountSats: string };
  address: string;
  // The block that confirmed the output (MINT and BUY carriers must be confirmed at or after the mint start).
  confirmedHeight: number;
};

// listunspent already leaves out immature coinbase outputs, so one confirmation is enough for the rest.
const MINIMUM_CONFIRMATIONS = 1;
const P2WPKH_SCRIPT_PREFIX = '0014';
const SATS_PER_BTC = 100_000_000n;

// Picks the largest confirmed P2WPKH outputs first: regtest halves the subsidy every 150 blocks, so after the mint
// window the newest coinbase outputs are worth nothing.
export async function selectFundingUtxos(runtime: any, count: number): Promise<FundingUtxo[]> {
  const rows: UnspentRow[] = await runtime.rpc('listunspent', MINIMUM_CONFIRMATIONS, 9_999_999, [], true, {},
    runtime.firstWallet);
  const tipHeight: number = await runtime.rpc('getblockcount');
  const { btcTextToSats } = await import(`${validator}/node-api/bitcoind-block-source.mjs`);
  const candidates = rows
    .filter((row) => row.confirmations >= MINIMUM_CONFIRMATIONS && row.spendable && row.solvable
      && row.address && row.scriptPubKey?.startsWith(P2WPKH_SCRIPT_PREFIX))
    .map((row) => toFundingUtxo(row, btcTextToSats(row.amount.toFixed(8)) as bigint, tipHeight))
    .filter((utxo) => BigInt(utxo.amountSats) > 0n)
    .sort((left, right) => compareAmountsDescending(BigInt(left.amountSats), BigInt(right.amountSats)));
  if (candidates.length < count) {
    throw new Error(`regtest wallet needs ${count} confirmed, spendable P2WPKH funding outputs`);
  }
  return candidates.slice(0, count);
}

// Proof-carrier reveals (TRANSFER, LIST, STAKE) have proof-bound outputs and no free change, so they are funded
// from a small output made for that purpose; any change must be one of the proof's own outputs.
export async function createSmallFundingUtxo(runtime: any, amountSats: bigint): Promise<FundingUtxo> {
  const address = await runtime.rpc('getnewaddress', '', 'bech32', runtime.firstWallet);
  const amountBtc = `${amountSats / SATS_PER_BTC}.${(amountSats % SATS_PER_BTC).toString().padStart(8, '0')}`;
  const txid = await runtime.rpc('sendtoaddress', address, amountBtc, '', '', false, true, null, 'unset', false, 1,
    runtime.firstWallet);
  await runtime.rpc('generatetoaddress', 1, runtime.minerAddress);
  const rows: UnspentRow[] = await runtime.rpc('listunspent', 1, 9_999_999, [address], true, {}, runtime.firstWallet);
  const row = rows.find((candidate) => candidate.txid === txid);
  if (!row?.scriptPubKey) throw new Error('regtest small funding output was not confirmed');
  return toFundingUtxo(row, amountSats, await runtime.rpc('getblockcount'));
}

// A confirmed output's height: the tip minus its confirmations, plus one (one confirmation = in the tip block).
function toFundingUtxo(row: UnspentRow, amountSats: bigint, tipHeight: number): FundingUtxo {
  const scriptHex = row.scriptPubKey as string;
  return {
    confirmedHeight: tipHeight - row.confirmations + 1,
    txid: row.txid,
    index: row.vout,
    scriptHex,
    amountSats: amountSats.toString(),
    witnessUtxo: { scriptHex, amountSats: amountSats.toString() },
    address: row.address as string,
  };
}

function compareAmountsDescending(left: bigint, right: bigint): number {
  if (left === right) return 0;
  return left > right ? -1 : 1;
}
