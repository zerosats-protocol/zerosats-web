import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

const supportedNetworks = ['mainnet', 'signet', 'regtest'] as const;

export function parseNetwork(value: string | undefined): ZsatNetwork {
  const network = value ?? 'regtest';
  if (!supportedNetworks.includes(network as (typeof supportedNetworks)[number])) {
    throw new TypeError(`Invalid VITE_ZSAT_NETWORK: ${network}`);
  }
  return network as ZsatNetwork;
}

// Signet internal-test hosts with no zerosats.com domain (VPS, LAN IP). Mainnet and regtest builds refuse the
// variable outright so it can never widen where a mainnet wallet signs its key-derivation message.
export function parseExtraSignetOrigins(value: string | undefined, network: ZsatNetwork): string[] {
  if (value === undefined || value.trim() === '') return [];
  if (network !== 'signet') throw new TypeError('ZSAT_EXTRA_SIGNET_ORIGINS is allowed only in signet builds');
  return value.split(',').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const url = new URL(entry);
    // The validator accepts only canonical HTTPS origins here (the wallet's Web Crypto needs a secure context too).
    if (url.protocol !== 'https:' || url.origin !== entry) {
      throw new TypeError(`ZSAT_EXTRA_SIGNET_ORIGINS entry is not a bare https origin: ${entry}`);
    }
    return url.origin;
  });
}
