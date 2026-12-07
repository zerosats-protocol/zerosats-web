import { afterEach, describe, expect, it } from 'vitest';
import { mockApi, setMockDivergenceActive } from '../src/api/mock-api';
import { estimateRemainingDays } from '../src/node/mint-progress';
import { getCirculatingAtomic } from '../src/pages/status-math';
import { getMintRaisedSats } from '../src/mint/pricing';
import { getMarketOpeningPrice } from '../src/market/opening-price';
import {
  MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
  MIN_VALID_NODES_TO_OPEN,
  OPEN_WARMUP_BLOCKS,
  PRICE_EVAL_INTERVAL_BLOCKS,
} from 'zerosats-validator/consensus';
import { getNextPriceEvaluationHeight } from '../src/market/price-view';
import { formatDigestWarning, getDigestWarningCodes } from '../src/components/DigestWarnings';
import { getMessage, loadLocale } from '../src/i18n';
import { ATOMIC_PER_SHARE, MINT_TOTAL_SUPPLY_ATOMIC } from 'zerosats-validator/consensus/params';
import { mintParameters } from '../src/node/network-params';
import { expectedOpeningPrice, expectedRaisedSats } from './helpers/mint-schedule';
import { getNodeDigestStatusDisplay } from '../src/pages/StatusSections';

// The mock status shows a mint two fifths sold.
const demoMintedShares = Math.floor(mintParameters().totalShares * 2 / 5);

afterEach(() => {
  setMockDivergenceActive(false);
});

describe('network status summary', () => {
  it('shows localized DIGEST state, accepted height and shortened pending txid', () => {
    const translate = (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
      .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage('en', key));
    const digest = {
      state: 'ready' as const,
      lastError: null,
      lastAttemptHeight: 840_120,
      lastAcceptedHeight: 840_119,
      pendingTxid: 'd'.repeat(64),
      stakeTxid: null,
    };
    expect(getNodeDigestStatusDisplay(digest, translate, 'en'))
      .toBe('Publishing checkpoints · Last accepted: block #840,119 · Pending: dddddddddddd…dddddddd');
    expect(getNodeDigestStatusDisplay({ ...digest, state: 'no_stake' }, translate, 'en'))
      .toContain('This node has not staked yet');
    expect(getNodeDigestStatusDisplay({ ...digest, state: 'error', lastError: 'relay offline' }, translate, 'en'))
      .toContain('Checkpoint error: relay offline');
    expect(getNodeDigestStatusDisplay(undefined, translate, 'en')).toBeNull();
  });
  it('reads the fee_capped DIGEST state like the normal publishing state', () => {
    const translate = (key: string) => getMessage('en', key);
    const digest = {
      state: 'fee_capped' as const, lastError: 'DIGEST_FEE_CAP_EXCEEDED', lastAttemptHeight: 840_120,
      lastAcceptedHeight: null, pendingTxid: null, stakeTxid: null,
    };
    expect(getNodeDigestStatusDisplay(digest, translate, 'en')).toBe('Publishing checkpoints');
  });
  it('shows recovering state in English and Chinese', async () => {
    await loadLocale('zh-CN');
    const translate = (locale: 'en' | 'zh-CN') => (key: string, values?: Record<string, string | number>) =>
      Object.entries(values ?? {}).reduce((message, [name, value]) =>
        message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
    const digest = {
      state: 'recovering' as const,
      lastError: null,
      lastAttemptHeight: 840_120,
      lastAcceptedHeight: 840_119,
      pendingTxid: null,
      stakeTxid: null,
    };

    expect(getNodeDigestStatusDisplay(digest, translate('en'), 'en'))
      .toBe('Recovering after a failed checkpoint · Last accepted: block #840,119');
    expect(getNodeDigestStatusDisplay(digest, translate('zh-CN'), 'zh-CN'))
      .toBe('检查点失败后正在恢复 · 最近接受：区块 #840,119');
  });
  it('maps known DIGEST errors to English and Chinese operator copy', async () => {
    await loadLocale('zh-CN');
    const digest = {
      state: 'error' as const,
      lastError: 'DIGEST_FEE_CAP_EXCEEDED',
      lastAttemptHeight: null,
      lastAcceptedHeight: null,
      pendingTxid: null,
      stakeTxid: null,
    };
    const translate = (locale: 'en' | 'zh-CN') => (key: string, values?: Record<string, string | number>) =>
      Object.entries(values ?? {}).reduce((message, [name, value]) =>
        message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));

    expect(getNodeDigestStatusDisplay(digest, translate('en'), 'en'))
      .toBe('Checkpoint error: The required fee is above the configured cap.');
    expect(getNodeDigestStatusDisplay(digest, translate('zh-CN'), 'zh-CN'))
      .toBe('检查点出错：所需手续费超过了配置上限。');
    const replacementDigest = { ...digest, lastError: 'DIGEST_REPLACEMENT_REJECTED' };
    expect(getNodeDigestStatusDisplay(replacementDigest, translate('en'), 'en'))
      .toBe('Checkpoint error: Bitcoin Core rejected the replacement; it will be retried.');
    expect(getNodeDigestStatusDisplay(replacementDigest, translate('zh-CN'), 'zh-CN'))
      .toBe('检查点出错：Bitcoin Core 拒绝了替换交易，系统会重试。');
  });
  it('shows unknown DIGEST error codes without rewriting them', () => {
    const digest = {
      state: 'error' as const,
      lastError: 'DIGEST_FUTURE_FAILURE',
      lastAttemptHeight: null,
      lastAcceptedHeight: null,
      pendingTxid: null,
      stakeTxid: null,
    };
    const translate = (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
      .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage('en', key));

    expect(getNodeDigestStatusDisplay(digest, translate, 'en'))
      .toBe('Checkpoint error: DIGEST_FUTURE_FAILURE');
  });
  it('renders validator warnings as localized copy followed by the cause code', () => {
    expect(formatDigestWarning('LOCAL_STATE_ROOT_MISMATCH', getMessage.bind(null, 'en')))
      .toBe(`${getMessage('en', 'market.divergenceWarning')} (LOCAL_STATE_ROOT_MISMATCH)`);
    expect(formatDigestWarning('UNRECOGNIZED_WARNING', getMessage.bind(null, 'zh-CN')))
      .toBe(`${getMessage('zh-CN', 'market.unknownDigestWarning')} (UNRECOGNIZED_WARNING)`);
  });
  it('computes circulating supply as issued atomic units minus burned atomic units', () => {
    expect(getCirculatingAtomic(987_654_321n, 123_456_789n)).toBe(864_197_532n);
    expect(getCirculatingAtomic(123_456_789n, 987_654_321n)).toBeNull();
  });

  it('calculates raised sats using the validator mint pricing schedule', () => {
    const { stageShares } = mintParameters();
    for (const sold of [1, stageShares, stageShares + 1, demoMintedShares]) {
      expect(getMintRaisedSats(sold)).toBe(expectedRaisedSats(sold));
    }
  });

  it('uses the same validator-derived opening price as the market page', () => {
    const { totalShares } = mintParameters();
    for (const sold of [1, demoMintedShares, totalShares]) {
      expect(getMarketOpeningPrice(sold)).toBe(expectedOpeningPrice(sold));
    }
  });

  it('uses validator next-evaluation heights at interval boundaries', () => {
    expect(getNextPriceEvaluationHeight(PRICE_EVAL_INTERVAL_BLOCKS - 1))
      .toBe(PRICE_EVAL_INTERVAL_BLOCKS);
    expect(getNextPriceEvaluationHeight(PRICE_EVAL_INTERVAL_BLOCKS))
      .toBe(PRICE_EVAL_INTERVAL_BLOCKS * 2);
  });

  it('converts remaining Bitcoin blocks to a rounded-up day estimate', () => {
    expect(estimateRemainingDays(144)).toBe(1);
    expect(estimateRemainingDays(145)).toBe(2);
    expect(estimateRemainingDays(1_008)).toBe(7);
  });

  it('shows the divergence warning only when the validator reports divergence', async () => {
    const normalStatus = await mockApi.getNetworkStatus();
    expect(normalStatus.digestConsensusRecord).toEqual({
      status: 'CONSENSUS',
      activeStakeCount: MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
      height: normalStatus.bitcoinHeight,
      computedStateRoot: '00'.repeat(32),
      digests: [],
    });
    expect(getDigestWarningCodes(normalStatus.digestConsensusRecord)).toEqual([]);
    expect(getDigestWarningCodes(null)).toEqual([]);

    setMockDivergenceActive(true);
    const divergedStatus = await mockApi.getNetworkStatus();
    expect(divergedStatus.digestConsensusRecord).toEqual({
      status: 'DIVERGED',
      activeStakeCount: MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
      height: divergedStatus.bitcoinHeight,
      computedStateRoot: '00'.repeat(32),
      digests: [{ height: divergedStatus.bitcoinHeight, stateRoot: '11'.repeat(32) }],
    });
    expect(getDigestWarningCodes(divergedStatus.digestConsensusRecord)).toEqual(['LOCAL_STATE_ROOT_MISMATCH']);
  });

  it('checks a divergence record at its own height even when the current tip advanced', () => {
    const record = {
      status: 'DIVERGED',
      activeStakeCount: MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
      height: 840_120,
      computedStateRoot: '00'.repeat(32),
      digests: [{ height: 840_120, stateRoot: '11'.repeat(32) }],
    };

    expect(getDigestWarningCodes(record, 840_124)).toEqual(['LOCAL_STATE_ROOT_MISMATCH']);
  });

  it('does not show digest warnings when the record has no height', () => {
    expect(getDigestWarningCodes({
      status: 'DIVERGED',
      activeStakeCount: MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
      computedStateRoot: '00'.repeat(32),
      digests: [{ height: 840_120, stateRoot: '11'.repeat(32) }],
    })).toEqual([]);
  });

  it('returns the mock network status fields with concrete public values', async () => {
    const status = await mockApi.getNetworkStatus();

    expect(status.bitcoinHeight).toBe(840_120);
    expect(status.nodeCount).toBe(12);
    expect(status.openingNodeThreshold).toBe(MIN_VALID_NODES_TO_OPEN);
    expect(status.observerNodeCount).toBe(12);
    expect(status.stakedNodeCount).toBe(0);
    expect(status.totalStakedAtomic).toBe(12_500_000_000_000n);
    expect(status.statusRoot).toBe(
      '8a4d7f21c0e3b695a1d4f8072e9c6b35a0f1d8e4c7b2a9635e0f1c8d4a7b2e69',
    );
    expect(status.matchingNodeCount).toBe(12);
    expect(status.mintedShares).toBe(demoMintedShares);
    expect(status.totalShares).toBe(mintParameters().totalShares);
    expect(status.totalSupplyAtomic).toBe(MINT_TOTAL_SUPPLY_ATOMIC);
    expect(status.issuedAtomic).toBe(BigInt(demoMintedShares) * ATOMIC_PER_SHARE);
    expect(status.cumulativeBurnAtomic).toBe(0n);
    expect(status.raisedSats).toBe(expectedRaisedSats(demoMintedShares));
    expect(status.mintRemainingBlocks).toBe(11_976);
    expect(status.recentTrades).toEqual([]);
    expect(status.volume24hSats).toBe(0n);
    expect(status.marketPriceSatsPerZsat).toBeNull();
    expect(status.treasuryAddress).toBe('bcrt1qpkjxjtcx3tuufzu38d8sffnldmx55pav74u2jd');
  });

  it('reports the premarket threshold and fallback details from validator constants', async () => {
    await mockApi.setStage('premarket');
    const status = await mockApi.getNetworkStatus();
    expect(status.stage).toBe('premarket');
    expect(status.stakedNodeCount).toBe(MIN_VALID_NODES_TO_OPEN - 1);
    expect(status.openingNodeThreshold).toBe(MIN_VALID_NODES_TO_OPEN);
    expect(status.openingWarmupBlocks).toBe(OPEN_WARMUP_BLOCKS);
    expect(status.openingWarmupElapsedBlocks).toBe(0);
    expect(status.fallbackHeight).toBeGreaterThan(status.bitcoinHeight);
  });
});
