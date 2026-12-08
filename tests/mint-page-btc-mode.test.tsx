import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import * as params from 'zerosats-validator/consensus/params';
import { projectNodeSnapshot } from '../src/api/node-backed-reads';
import type { MintStageView, StatusView } from '../src/api/node-client';
import { MintReferralSplit } from '../src/components/MintReferralSplit';
import { MintStagePrices } from '../src/components/MintStagePrices';
import { getMintPricing } from '../src/mint/pricing';
import { shownMintRule } from '../src/mint/referral-mode';
import { mintPaymentQuote, mintStageView, mintTotalSupplyAtomic } from '../src/node/network-params';

// Design DESIGN-MINT-REFERRAL-BTC-20261207 section 4: under "btc-10pct" a share is 10,000 ZSAT, all to the buyer, at
// the same price per ZSAT; the first stage costs 100,000 sats a share, +10,000 a stage up to stage 11, +20,000 after.
const BTC = 'btc-10pct' as const;
const NOTE = 'zsat-note-v1' as const;

describe('the mint pricing of either MINT referral mode', () => {
  it('prices a btc-10pct share at 10,000 ZSAT and keeps the zsat-note-v1 share as it was', () => {
    const btc = mintStageView(0, 'regtest', BTC).stages.map((stage) => stage.priceSatsPerShare);
    const expected = Array.from({ length: 21 }, (_, index) => index < 11
      ? 100_000 + index * 10_000
      : 200_000 + (index - 10) * 20_000);
    expect(btc).toEqual(expected);
    expect(mintPaymentQuote(1, 0, 'regtest', BTC)).toBe(100_000n);
    const noteShare = 10n * params.ZSAT_PER_SHARE;
    expect(mintPaymentQuote(1, 0, 'regtest', NOTE)).toBe(noteShare);
    expect(mintPaymentQuote(1, 0, 'regtest')).toBe(noteShare);
    expect(mintPaymentQuote(1, 0, 'mainnet')).toBe(100_000n);
    expect(getMintPricing(0, 2, BTC).mintCostSats).toBe(200_000n);
    expect(getMintPricing(0, 2, null).mintCostSats).toBe(getMintPricing(0, 2).mintCostSats);
  });

  it('counts the supply of a btc-10pct MINT without referral rewards', () => {
    const shares = BigInt(params.NETWORK_MINT_PARAMETERS.regtest.totalShares);
    expect(mintTotalSupplyAtomic('regtest', BTC)).toBe(shares * 10_000n * params.ATOMIC_PER_ZSAT);
    expect(mintTotalSupplyAtomic('regtest', NOTE))
      .toBe(shares * (params.ATOMIC_PER_SHARE + params.REFERRAL_REWARD_ATOMIC_PER_SHARE));
  });
});

const stages = (perShare: bigint) => params.CONSENSUS_MINT_ECONOMICS.stageUnitPricesSatsPerZsat.map((price, index) => ({
  stage: index + 1, priceSatsPerZsat: price, priceSatsPerShare: price * Number(perShare) }));
const mintView = (referralMode?: string): MintStageView => ({
  height: 100, mintSoldAtomic: '0', soldShares: 0, mintCloseHeight: 120, currentStage: 1, soldInCurrentStage: 0,
  totalSold: 0, stages: stages(10_000n), ...(referralMode === undefined ? {} : { referralMode }),
});
const status = { network: 'regtest', height: 100, ruleVersion: 1, stateRoot: 'a'.repeat(64), market: null,
  protocol: {}, stats: { mintStartHeight: 90, validNodeCount: 0, marketOpenHeight: null, blocksUntilMarketOpen: null },
  syncStoppedAtHeight: null } as unknown as StatusView;
const fees = { targets: { '1': { feeRateSatPerVb: 9, estimated: true }, '3': { feeRateSatPerVb: 4, estimated: true },
  '6': { feeRateSatPerVb: 2, estimated: false } } } as const;

describe('the mint view of the node snapshot', () => {
  it('carries the mode the nodes report, the network default without one, and null for a mode not allowed', () => {
    expect(projectNodeSnapshot(status, mintView(BTC), fees, 'regtest').mintReferralMode).toBe(BTC);
    expect(projectNodeSnapshot(status, mintView(), fees, 'regtest').mintReferralMode).toBe(NOTE);
    expect(projectNodeSnapshot(status, mintView(), fees, 'signet').mintReferralMode).toBe(NOTE);
    expect(projectNodeSnapshot(status, mintView(BTC), fees, 'signet').mintReferralMode).toBeNull();
    expect(projectNodeSnapshot(status, mintView(BTC), fees, 'regtest').mintStages).toEqual(stages(10_000n));
  });
});

// The text of a tree of intrinsic elements.
function text(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'object') return text((node as VNode<{ children?: unknown }>).props.children);
  return String(node);
}
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key);

describe('the mint page under btc-10pct', () => {
  it('shows the stage table the nodes serve', () => {
    const served = stages(10_000n).map((stage) => ({ ...stage, priceSatsPerShare: stage.priceSatsPerShare + 1 }));
    const shown = text(MintStagePrices({ soldShares: 0, mode: BTC, nodeStages: served, locale: 'en', t }));
    expect(shown).toContain('"priceSatsPerShare":"100,001"');
    expect(shown).toContain('"priceSatsPerShare":"400,001"');
    const local = text(MintStagePrices({ soldShares: 0, mode: BTC, locale: 'en', t }));
    expect(local).toContain('"priceSatsPerShare":"100,000"');
  });

  // Twenty-fifth review L-5: only regtest, whose nodes choose the MINT rule, shows one node's table.
  it('shows the local stage table on networks that fix their MINT rule', () => {
    const served = stages(10_000n).map((stage) => ({ ...stage, priceSatsPerShare: stage.priceSatsPerShare + 1 }));
    expect(text(MintStagePrices({ soldShares: 0, mode: BTC, nodeStages: served, network: 'regtest', locale: 'en', t })))
      .toContain('"priceSatsPerShare":"100,001"');
    for (const network of ['signet', 'mainnet'] as const) {
      const shown = text(MintStagePrices({ soldShares: 0, mode: BTC, nodeStages: served, network, locale: 'en', t }));
      expect(shown, network).not.toContain('100,001');
    }
  });

  it('splits a payment 90/10 between the project and the referrer, all to the project below 546 sats', () => {
    expect(text(MintReferralSplit({ paymentSats: 100_005n, locale: 'en', t })))
      .toContain('"projectSats":"90,005","referrerSats":"10,000"');
    expect(text(MintReferralSplit({ paymentSats: 5_459n, locale: 'en', t }))).toBe('mint.referralSplitBelowDust');
    expect(text(MintReferralSplit({ paymentSats: 5_460n, locale: 'en', t }))).toContain('"referrerSats":"546"');
  });
});

describe('the MINT rule a page shows', () => {
  it('follows the nodes, and the network\'s own mode when they report none or one it does not run', () => {
    expect(shownMintRule(BTC, 'regtest')).toEqual({ mode: BTC, btc: true, zsatPerShare: 10_000n });
    expect(shownMintRule(undefined, 'signet')).toEqual({ mode: NOTE, btc: false, zsatPerShare: params.ZSAT_PER_SHARE });
    expect(shownMintRule(null, 'signet').btc).toBe(false);
    expect(shownMintRule(undefined, 'mainnet').btc).toBe(true);
  });
});
