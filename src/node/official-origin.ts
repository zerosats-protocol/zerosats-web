import { isOfficialOrigin } from 'zerosats-validator/consensus/browser';
import { OFFICIAL_ORIGINS } from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

// Extra signet origins fixed at build time from ZSAT_EXTRA_SIGNET_ORIGINS (always empty outside signet builds).
export const EXTRA_SIGNET_ORIGINS: readonly string[] = (import.meta.env?.VITE_ZSAT_EXTRA_SIGNET_ORIGINS ?? '')
  .split(',')
  .filter(Boolean);

// Only signet passes the extra list; the validator ignores it for mainnet, and mainnet builds refuse to set it.
export function isAllowedSigningOrigin(origin: string, network: ZsatNetwork): boolean {
  return network === 'signet'
    ? isOfficialOrigin(origin, network, { extraSignetOrigins: EXTRA_SIGNET_ORIGINS })
    : isOfficialOrigin(origin, network);
}

// What the block message lists; regtest also accepts local and private-network addresses (validator rule).
export function expectedSigningOrigins(network: ZsatNetwork): string[] {
  const extra = network === 'signet' ? EXTRA_SIGNET_ORIGINS : [];
  return [...OFFICIAL_ORIGINS[network], ...extra];
}
