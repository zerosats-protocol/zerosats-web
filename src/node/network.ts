import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { parseNetwork } from './network-config';

// import.meta.env is absent when Playwright loads this module in Node; parseNetwork then uses its default.
export const ACTIVE_NETWORK = parseNetwork(import.meta.env?.VITE_ZSAT_NETWORK);

export type { ZsatNetwork };

// Golden vector from e2e1/fixtures/encoding-v1/address-vectors.json.
export const ACTIVE_DEMO_ADDRESS =
  [
    'rzsat1qqqsqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq',
    'pf8qj2ftv5wz0zuhwtzkna06nwcnmyrtg64k3jwlnhptgsyl3gsfxmvw39',
  ].join('');
