import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { createStakeProofInBrowser, setWalletNetwork } from 'zerosats-validator/wallet-browser';
import {
  ATOMIC_PER_ZSAT,
  GENESIS_RULE_VERSION,
  MAX_LIST_LOTS,
  MIN_LOT_PRICE_SATS,
  minLotPriceSatsForRuleVersion,
  NETWORK_MARKET_PARAMETERS,
  NETWORK_MINT_PARAMETERS,
  SIGNET_MINT_STAGE_SHARES,
  VOUCHER_PRICE_SATS,
  VOUCHERS_PER_MINT,
} from 'zerosats-validator/consensus/params';
import { getConsensusParameters } from 'zerosats-validator/consensus';
import { decodeZsatAddress, encodeZsatAddress } from 'zerosats-validator/consensus/browser';
import { minimumStandardLotZsat, splitIntoStandardLots } from '../src/market/list-lot-limits';
import { minimumLotMilliZsat } from '../src/market/quotes';
import { mintParameters, mintPaymentQuote, mintStageView, mintStartHeight } from '../src/node/network-params';
import { requirePositiveTransferAmount } from '../src/wallet/transfer-amount-validation';
import { getMarketOpeningPrice } from '../src/market/opening-price';
import { selectCurrentMarketPrice } from '../src/market/use-market-page-data';
import { expectedRaisedSats } from './helpers/mint-schedule';

const validatorEntry = import.meta.resolve('zerosats-validator/wallet-browser');
const proofDirectory = new URL('../build/transfer2x2-referral/', validatorEntry);

async function stakeProofFiles() {
  const wasm = await readFile(new URL('transfer2x2-referral_js/transfer2x2-referral.wasm', proofDirectory));
  const zkey = await readFile(new URL('transfer2x2-referral-local-test.zkey', proofDirectory));
  const verificationKey = JSON.parse(await readFile(new URL('verification_key.json', proofDirectory), 'utf8'));
  return { wasm, zkey, verificationKey };
}

describe('signet deployment parameter gate', () => {
  // A signet build sets this in src/main.tsx before the app renders.
  beforeAll(() => setWalletNetwork('signet'));

  // Validator 492b7ba6b fixed the browser STAKE minimum (46c2f786c used mainnet's 100,000 ZSAT on signet).
  it('proves a 1,000 ZSAT browser STAKE from a synthetic note', async () => {
    const minimumStakeAtomic = NETWORK_MARKET_PARAMETERS.signet.minimumStakeAtomic;
    expect(minimumStakeAtomic).toBe(100_000_000_000n);
    const note = {
      ownerPk: '7110303097080024260800444665787206606103183587082596139871399733998958991511',
      valueAtomic: '100000000000',
      credits: '0',
      rho: '5001',
      s: '91',
      commitment: '3921373035153494060264037642228378825149591160667526266349400560995297406139',
    };
    const proof = await createStakeProofInBrowser({
      inputs: [{ note, spendSecret: '123456789' }],
      leafCommitments: [note.commitment],
      seedHex: 'a1'.repeat(32),
      stakeAtomic: minimumStakeAtomic,
      nodePayoutScriptHex: `5120${'a1'.repeat(32)}`,
      nodeSignPk: 'b2'.repeat(32),
      outputs: [{ scriptHex: '51024e73', sats: 240 }],
      changeViewKeyIndex: 1,
      refundViewKeyIndex: 2,
      ...await stakeProofFiles(),
    });
    expect((proof.stake as { stakeAtomic: string }).stakeAtomic).toBe('100000000000');
    expect((proof.changeNote as { value: string }).value).toBe('0');
  }, 30_000);

  it('reads the signet mint window and shares from the validator, which holds this reset\'s values', () => {
    const signet = getConsensusParameters('signet') as unknown as Record<string, number>;
    // The frontend has no copy of these: its parameters are the validator's.
    expect(mintStartHeight('signet')).toBe((NETWORK_MINT_PARAMETERS.signet as { mintStartHeight?: number }).mintStartHeight);
    expect(mintParameters('signet').durationBlocks).toBe(signet.MINT_DURATION_BLOCKS);
    expect(mintParameters('signet').stageShares).toBe(signet.MINT_STAGE_SHARES);
    expect(mintParameters('signet').totalShares).toBe(signet.MINT_TOTAL_SHARES);
    // This reset's deployment values (2026-11-11): a gate against linking a validator built for another signet.
    expect(mintStartHeight('signet')).toBe(330_980);
    expect(signet.MINT_DURATION_BLOCKS).toBe(144);
    expect(signet.MINT_STAGE_SHARES).toBe(2);
  });

  it('prices signet MINT stages and voucher payment', () => {
    const parameters = NETWORK_MINT_PARAMETERS.signet;
    expect(parameters.stageShares).toBe(SIGNET_MINT_STAGE_SHARES);
    expect(parameters.totalShares).toBe(SIGNET_MINT_STAGE_SHARES * parameters.stageUnitPricesSatsPerZsat.length);
    expect(mintStageView(2, 'signet').currentStage).toBe(2);
    // Shares 2 and 3 straddle the first stage boundary, each paid at its own stage price.
    expect(mintPaymentQuote(2, 1, 'signet')).toBe(expectedRaisedSats(3, 'signet') - expectedRaisedSats(1, 'signet'));
    expect(VOUCHERS_PER_MINT).toBe(5);
    expect(VOUCHER_PRICE_SATS * BigInt(VOUCHERS_PER_MINT)).toBe(25_000n);
  });

  it('uses the last sold signet share at the 10-share stage boundary', () => {
    expect(mintStageView(10, 'signet').soldInCurrentStage).toBe(0);
    expect(NETWORK_MINT_PARAMETERS.signet.stageShares).toBe(2);
    expect(getMarketOpeningPrice(10, 'signet')).toBe(14);
    expect(getMarketOpeningPrice(11, 'signet')).toBe(15);
  });

  it('uses node current price instead of the signet opening price', () => {
    const input = { useRegtestMarket: false, hasReplay: false, replayPrice: null,
      isNodeDataSource: true, nodePrice: 14, marketOpen: true, openingPrice: 15 };
    expect(selectCurrentMarketPrice(input)).toBe(14);
    expect(selectCurrentMarketPrice({ ...input, nodePrice: undefined })).toBeNull();
  });

  it('limits signet LIST to standard lots worth the minimum lot price, under the lot cap', () => {
    expect(MIN_LOT_PRICE_SATS).toBe(100_000n);
    expect(minimumLotMilliZsat(10)).toBe(10_000_000n);
    expect(minimumStandardLotZsat(10, minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION))).toBe(10_000n);
    expect(splitIntoStandardLots(250_000n, 10_000n)).toEqual({
      lotsZsat: [50_000n, 200_000n], listedZsat: 250_000n, remainderZsat: 0n,
    });
    expect(MAX_LIST_LOTS).toBe(20);
  });

  it('decodes the signet transfer HRP and accepts one atomic unit', () => {
    const viewPkHex = NETWORK_MINT_PARAMETERS.signet.noReferrerRewardViewPkHex;
    const encoded = encodeZsatAddress({ network: 'signet', ownerPk: '1', viewPk: viewPkHex });
    expect(encoded.startsWith('tzsat1')).toBe(true);
    expect(decodeZsatAddress(encoded, 'signet')).toEqual({
      network: 'signet', version: 0, ownerPk: '1', viewPkHex,
    });
    expect(() => requirePositiveTransferAmount(1n)).not.toThrow();
    expect(() => requirePositiveTransferAmount(0n)).toThrow('TRANSFER amount must be positive');
    expect(ATOMIC_PER_ZSAT).toBe(100_000_000n);
  });
});

describe('total supply per network', () => {
  it('counts signet supply from its 42 shares', async () => {
    const { mintTotalSupplyAtomic } = await import('../src/node/network-params');
    const { ATOMIC_PER_SHARE, REFERRAL_REWARD_ATOMIC_PER_SHARE, MINT_TOTAL_SUPPLY_ATOMIC } =
      await import('zerosats-validator/consensus/params');
    expect(mintTotalSupplyAtomic('signet')).toBe(42n * (ATOMIC_PER_SHARE + REFERRAL_REWARD_ATOMIC_PER_SHARE));
    expect(mintTotalSupplyAtomic('mainnet')).toBe(MINT_TOTAL_SUPPLY_ATOMIC);
  });
});
