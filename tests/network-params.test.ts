import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ATOMIC_PER_ZSAT, MINT_STAGE_SHARES, SIGNET_MINT_STAGE_SHARES, ZSAT_PER_SHARE,
} from 'zerosats-validator/consensus/params';
import { marketParameters, mintParameters, mintPaymentQuote, mintStageView } from '../src/node/network-params';

const MINT_STAGE_UNIT_PRICES_SATS_PER_ZSAT = mintParameters('mainnet').stageUnitPricesSatsPerZsat;
const stageCount = MINT_STAGE_UNIT_PRICES_SATS_PER_ZSAT.length;
const signetTotalShares = SIGNET_MINT_STAGE_SHARES * stageCount;
const formalTotalShares = MINT_STAGE_SHARES * stageCount;

describe('per-network protocol values (validator 89b0238bd)', () => {
  it('runs a short signet MINT and an early signet market open', () => {
    expect(mintParameters('signet')).toMatchObject({
      durationBlocks: 144, stageShares: SIGNET_MINT_STAGE_SHARES, totalShares: signetTotalShares,
    });
    expect(marketParameters('signet')).toMatchObject({
      minimumStakeAtomic: 1_000n * ATOMIC_PER_ZSAT,
      openFallbackDelayBlocks: 144,
      fallbackMinimumNodes: 1,
      marketWarmupBlocks: 36,
    });
  });

  it('keeps the formal values on regtest and mainnet', () => {
    for (const network of ['regtest', 'mainnet'] as const) {
      expect(mintParameters(network)).toMatchObject({ durationBlocks: 12_096, stageShares: MINT_STAGE_SHARES, totalShares: formalTotalShares });
      expect(marketParameters(network)).toMatchObject({
        minimumStakeAtomic: 100_000n * ATOMIC_PER_ZSAT,
        minimumNodes: 10,
        openFallbackDelayBlocks: 1_008,
        marketWarmupBlocks: 144,
      });
    }
  });
});

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('network-dependent validator calls', () => {
  // Each takes the network's parameters; only network-params.ts may call it, so none falls back to a default.
  for (const call of ['getMarketOpenStatus(', 'getMintStageView(', 'quoteMintPayment(']) {
    it(`calls ${call}) only from network-params.ts`, () => {
      const callers = sourceFiles('src').filter((path) => readFileSync(path, 'utf8').includes(call));
      expect(callers).toEqual([join('src', 'node', 'network-params.ts')]);
    });
  }
});

describe('mint stage view per network', () => {
  it('ends the signet MINT at its last share: every stage has the signet stage size', () => {
    const view = mintStageView(signetTotalShares, 'signet');
    expect(view.stages).toHaveLength(stageCount);
    expect(view.totalSold).toBe(signetTotalShares);
    expect(view.currentStage).toBe(stageCount);
    expect(view.soldInCurrentStage).toBe(SIGNET_MINT_STAGE_SHARES);
    expect(view.stages[stageCount - 1]).toMatchObject({
      stage: stageCount, priceSatsPerZsat: MINT_STAGE_UNIT_PRICES_SATS_PER_ZSAT[stageCount - 1],
    });
  });

  it('prices a signet stage boundary with the signet stage size', () => {
    // With 1 sold, shares 2 and 3 are the last of stage 1 and the first of stage 2, each at its own price per share.
    const [stage1Price, stage2Price] = MINT_STAGE_UNIT_PRICES_SATS_PER_ZSAT.map(BigInt);
    expect(SIGNET_MINT_STAGE_SHARES).toBe(2);
    expect(mintPaymentQuote(2, 1, 'signet')).toBe((stage1Price + stage2Price) * ZSAT_PER_SHARE);
  });

  it('keeps the formal share table on regtest', () => {
    const view = mintStageView(formalTotalShares, 'regtest');
    expect(view.stages).toHaveLength(stageCount);
    expect(view.totalSold).toBe(formalTotalShares);
    expect(view.soldInCurrentStage).toBe(MINT_STAGE_SHARES);
  });
});
