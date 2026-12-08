import {
  MAX_CLAIM_OWNERS,
  MAX_MINT_SHARES_PER_TX,
  STATUS_DIGEST_INTERVAL_BLOCKS,
} from 'zerosats-validator/consensus/params';
import { ZSAT_PER_SHARE } from '../validator/pending-exports';
import { mintParameters, mintStartHeight } from '../node/network-params';

// UNSTAKE_DELAY_BLOCKS is exported only by the validator's wallet entry, which the browser bundle may load only
// dynamically. The document renderer runs at build time (never in the browser bundle), so it loads that entry here.
const { UNSTAKE_DELAY_BLOCKS } = await import('zerosats-validator/wallet-browser');

export type DocumentConstantValue = bigint | number | string | null;

// Constants the documentation reads from the validator and from this build's network parameters. A null value (the
// mint start height before it is announced) renders as the locale's "not announced" text.
export const BUILD_DOCUMENT_CONSTANTS: Readonly<Record<string, DocumentConstantValue>> = Object.freeze({
  MAX_MINT_SHARES_PER_TX,
  MAX_CLAIM_OWNERS,
  UNSTAKE_DELAY_BLOCKS,
  STATUS_DIGEST_INTERVAL_BLOCKS,
  MINT_START_HEIGHT: mintStartHeight(),
  MINT_DURATION_BLOCKS: mintParameters().durationBlocks,
});

export interface MintStagePriceRow {
  readonly stage: number;
  readonly satsPerZsat: number;
  readonly satsPerShare: bigint;
}

// One row per mint stage, from the build network's stage price table; a share is ZSAT_PER_SHARE ZSAT (by the network's
// MINT referral mode).
export function mintStagePriceRows(): readonly MintStagePriceRow[] {
  return mintParameters().stageUnitPricesSatsPerZsat.map((satsPerZsat, index) => ({
    stage: index + 1,
    satsPerZsat,
    satsPerShare: BigInt(satsPerZsat) * ZSAT_PER_SHARE,
  }));
}
