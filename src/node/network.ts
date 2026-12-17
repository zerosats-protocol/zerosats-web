import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { parseNetwork } from './network-config';

// import.meta.env is absent when Node loads this module. The build's documentation generator (vite.config.ts) is such a
// case and must use the network being built, so the environment variable is read there; without one, as in Playwright,
// parseNetwork uses its default.
export const ACTIVE_NETWORK = parseNetwork(
  import.meta.env?.VITE_ZSAT_NETWORK ?? globalThis.process?.env?.VITE_ZSAT_NETWORK,
);

export type { ZsatNetwork };

// Golden vector from e2e1/fixtures/encoding-v1/address-vectors.json.
export const ACTIVE_DEMO_ADDRESS =
  [
    'rzsat1qqqsqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq',
    'pf8qj2ftv5wz0zuhwtzkna06nwcnmyrtg64k3jwlnhptgsyl3gsfxmvw39',
  ].join('');
