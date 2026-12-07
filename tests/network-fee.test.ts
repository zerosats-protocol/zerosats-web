import { describe, expect, it } from 'vitest';
import { estimateTxFeeSats, VOUCHER_PRICE_SATS, VOUCHERS_PER_MINT } from 'zerosats-validator/consensus';
import { getMessage } from '../src/i18n';
import {
  estimateNetworkFee,
  estimateTransferNetworkFee,
  getMintTotalSats,
  getTransferFeeEstimate,
} from '../src/fees/network-fee';

describe('network fee estimates', () => {
  it('estimates a default two-input transfer fee at 2 sats/vB', () => {
    expect(estimateTransferNetworkFee(2, { inputCount: 2, outputCount: 1 })).toBe(1_116n);
  });

  it('estimates a three-input transfer fee at 2 sats/vB', () => {
    expect(estimateTransferNetworkFee(2, { inputCount: 3, outputCount: 1 })).toBe(1_210n);
  });

  it('estimates a transfer fee above the former full-privacy cap', () => {
    expect(getTransferFeeEstimate(4)).toEqual({ networkFeeSats: 2_232n });
    expect(getTransferFeeEstimate(3)).toEqual({ networkFeeSats: 1_674n });
  });

  it('estimates the mint fee and adds all mint costs as BigInt', () => {
    const networkFeeSats = estimateNetworkFee('MINT', {}, 2);
    expect(networkFeeSats).toBe(1_000n);
    expect(networkFeeSats).toBe(estimateTxFeeSats('MINT', {}, 2).totalFeeSats);
    const voucherFeeSats = VOUCHER_PRICE_SATS * BigInt(VOUCHERS_PER_MINT);
    expect(getMintTotalSats(30_000n, voucherFeeSats, networkFeeSats!)).toBe(56_000n);
  });

  it('estimates a five-record claim fee', () => {
    expect(estimateNetworkFee('CLAIM', { recordCount: 5 }, 2)).toBe(1_856n);
  });

  it('estimates a one-lot listing fee', () => {
    expect(estimateNetworkFee('LIST', { lotCount: 1 }, 2)).toBe(1_362n);
  });

  it('estimates a three-lot single-seller buy fee', () => {
    expect(estimateNetworkFee('BUY', { lotCount: 3, sellerCount: 1 }, 2)).toBe(1_370n);
  });

  it('estimates a cancel fee', () => {
    expect(estimateNetworkFee('CANCEL', {}, 2)).toBe(840n);
  });

  it('uses wallet determined text when a fee rate is unavailable', () => {
    expect(estimateNetworkFee('MINT', {}, null)).toBeNull();
    expect(getMessage('en', 'mint.walletDetermines')).toBe('Determined by wallet');
  });
});

describe('the fee a CANCEL confirmation shows', () => {
  it('is one CANCEL per listing: lots of one listing cost one, lots of two listings cost two', async () => {
    const { estimateCancelNetworkFee, estimateNetworkFee } = await import('../src/fees/network-fee');
    const one = estimateNetworkFee('CANCEL', {}, 2) ?? 0n;
    expect(one).toBeGreaterThan(0n);
    expect(estimateCancelNetworkFee([{ listingTxid: 'a' }, { listingTxid: 'a' }], 2)).toBe(one);
    expect(estimateCancelNetworkFee([{ listingTxid: 'a' }, { listingTxid: 'b' }, { listingTxid: 'a' }], 2))
      .toBe(one * 2n);
    expect(estimateCancelNetworkFee([{ listingTxid: 'a' }], null)).toBeNull();
  });
});
