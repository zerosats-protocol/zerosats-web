import { NETWORK_MARKET_PARAMETERS } from 'zerosats-validator/consensus/params';
import { ACTIVE_NETWORK } from '../node/network';

export type MarketNetwork = keyof typeof NETWORK_MARKET_PARAMETERS;

export type NoReferrerPayoutAvailability =
  | { available: true; scriptHex: string; address: string }
  | { available: false; reasonCode: 'PROTOCOL_PAYOUT_SCRIPT_NOT_CONFIGURED' };

export function getNoReferrerPayoutAvailability(
  network: MarketNetwork = ACTIVE_NETWORK,
): NoReferrerPayoutAvailability {
  const scriptHex = NETWORK_MARKET_PARAMETERS[network].noReferrerPayoutScriptHex;
  const address = NETWORK_MARKET_PARAMETERS[network].noReferrerPayoutAddress;
  if (!scriptHex) {
    return { available: false, reasonCode: 'PROTOCOL_PAYOUT_SCRIPT_NOT_CONFIGURED' };
  }
  return { available: true, scriptHex, address };
}
