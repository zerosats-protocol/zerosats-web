import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

export function marketNetworkLabel(network: ZsatNetwork): string {
  return network.toUpperCase();
}
