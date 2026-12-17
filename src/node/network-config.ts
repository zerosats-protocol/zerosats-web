import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

const supportedNetworks = ['mainnet', 'signet', 'regtest', 'rehearsal'] as const;

export function parseNetwork(value: string | undefined): ZsatNetwork {
  const network = value ?? 'regtest';
  if (!supportedNetworks.includes(network as (typeof supportedNetworks)[number])) {
    throw new TypeError(`Invalid VITE_ZSAT_NETWORK: ${network}`);
  }
  return network as ZsatNetwork;
}

// Origins of sites that are not the rehearsal: their browser storage and their wallet connections belong to another
// network (storage is per origin).
const OTHER_SITES = ['https://zerosats.com', 'https://www.zerosats.com', 'https://signet.zerosats.com'];

// Signet internal-test hosts with no zerosats.com domain (VPS, LAN IP), and the rehearsal's own site, which has no
// built-in origin: its production build must name one (scripts/build.mjs). Mainnet and regtest builds refuse the
// variable outright so it can never widen where a mainnet wallet signs its key-derivation message.
export function parseExtraSignetOrigins(value: string | undefined, network: ZsatNetwork): string[] {
  if (value === undefined || value.trim() === '') return [];
  if (network !== 'signet' && network !== 'rehearsal') {
    throw new TypeError('ZSAT_EXTRA_SIGNET_ORIGINS is allowed only in signet and rehearsal builds');
  }
  return value.split(',').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const url = new URL(entry);
    // The validator accepts only canonical HTTPS origins here (the wallet's Web Crypto needs a secure context too).
    if (url.protocol !== 'https:' || url.origin !== entry) {
      throw new TypeError(`ZSAT_EXTRA_SIGNET_ORIGINS entry is not a bare https origin: ${entry}`);
    }
    if (network === 'rehearsal' && OTHER_SITES.includes(url.origin)) {
      throw new TypeError(`The rehearsal needs an origin of its own, not ${entry}`);
    }
    return url.origin;
  });
}
