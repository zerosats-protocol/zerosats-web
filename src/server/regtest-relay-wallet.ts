// The node relay pays from its own wallet holding only small SegWit outputs, as a deployed node does (zsat-relay).
// Each relayed transaction spends two of them (commit and reveal), within the node's advance limit.
export const RELAY_WALLET_NAME = 'zsat-relay';
const RELAY_FUNDING_OUTPUTS = 8;
const RELAY_FUNDING_BTC = 0.01;

type Rpc = (method: string, ...args: unknown[]) => Promise<any>;

export async function fundRelayWallet(
  rpc: Rpc,
  wallets: { relayWallet: string; fundingWallet: string; minerAddress: string },
): Promise<string> {
  await rpc('createwallet', wallets.relayWallet);
  const funding: Record<string, number> = {};
  for (let index = 0; index < RELAY_FUNDING_OUTPUTS; index += 1) {
    funding[await rpc('getnewaddress', '', 'bech32', wallets.relayWallet)] = RELAY_FUNDING_BTC;
  }
  await rpc('sendmany', '', funding, wallets.fundingWallet);
  // The relay wallet only spends confirmed outputs.
  await rpc('generatetoaddress', 1, wallets.minerAddress);
  return rpc('getnewaddress', '', 'bech32', wallets.relayWallet);
}
