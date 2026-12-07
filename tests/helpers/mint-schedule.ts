import { ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { mintParameters } from '../../src/node/network-params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

// The mint price schedule worked out independently of the code under test: each stage sells `stageShares` shares at
// its own sats-per-ZSAT price, and a share is ZSAT_PER_SHARE ZSAT.
export function expectedRaisedSats(soldShares: number, network?: ZsatNetwork): bigint {
  const { stageShares, stageUnitPricesSatsPerZsat } = mintParameters(network);
  let raised = 0n;
  for (let share = 0; share < soldShares; share += 1) {
    raised += BigInt(stageUnitPricesSatsPerZsat[Math.floor(share / stageShares)]) * ZSAT_PER_SHARE;
  }
  return raised;
}

// The price of the last sold share (the market's opening price once minting has sold that many shares).
export function expectedOpeningPrice(soldShares: number, network?: ZsatNetwork): number {
  const { stageShares, stageUnitPricesSatsPerZsat } = mintParameters(network);
  return stageUnitPricesSatsPerZsat[Math.floor((soldShares - 1) / stageShares)];
}
