import { OPENING_PRICE_FALLBACK_SATS_PER_ZSAT } from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { lastMintedSharePrice } from '../node/network-params';

export function getMarketOpeningPrice(mintedShares: number, network?: ZsatNetwork): number {
  return mintedShares > 0
    ? lastMintedSharePrice(mintedShares, network)
    : OPENING_PRICE_FALLBACK_SATS_PER_ZSAT;
}
