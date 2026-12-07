// The sole frontend adapter for validator Bitcoin address/script conversion.
import { ALLOWED_PAYOUT_SCRIPT_TYPES, bitcoinAddressToScriptHex } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

const NETWORK_PREFIX: Record<ZsatNetwork, string> = { mainnet: 'bc1', signet: 'tb1', regtest: 'bcrt1' };

export function defaultStakePayoutAddress(connectedBitcoinAddress: string | undefined): string {
  return connectedBitcoinAddress ?? '';
}

export function stakePayoutScriptHex(address: string, network: ZsatNetwork): string {
  try {
    return bitcoinAddressToScriptHex(address.trim(), network);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ADDRESS_TYPE_NOT_ALLOWED') {
      throw Object.assign(new Error('Only supported payout address types are allowed.'), {
        code: 'ADDRESS_TYPE_NOT_ALLOWED',
      });
    }
    throw Object.assign(new Error('The payout address is invalid for this network.'), {
      code: 'STAKE_PAYOUT_ADDRESS_INVALID',
    });
  }
}

// The address prefixes a payout address may start with on this network, e.g. "bc1p" ("bc1q / bc1p" when both types).
export function payoutAddressTypes(network: ZsatNetwork): string {
  const prefix = NETWORK_PREFIX[network];
  const versions = Object.values(ALLOWED_PAYOUT_SCRIPT_TYPES).map((pattern) =>
    `${prefix}${pattern.source.startsWith('0014') || pattern.source.startsWith('0020') ? 'q' : 'p'}`);
  return [...new Set(versions)].join(' / ');
}
