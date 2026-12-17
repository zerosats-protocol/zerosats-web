import { describe, expect, it } from 'vitest';
import {
  ADDRESS_ERROR_CODES,
  decodeReferralCode,
  decodeZsatAddress,
  encodeReferralCode,
  encodeZsatAddress,
} from 'zerosats-validator/consensus/browser';
import { validateReferralCode, firstMintKeyIndex, mintReferrerOption,
  selectOwnReferralIdentities } from '../src/referral/referral-code';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import { MINT_KEY_SCAN_GAP_LIMIT } from 'zerosats-validator/wallet-browser';
import { getNoReferrerRewardAddress } from '../src/validator/no-referrer-reward-address';
import en from '../src/i18n/en.json';
import zh from '../src/i18n/zh-CN.json';

describe('referral code handling', () => {
  it('maps a tzsat1 payment address to the specific referral error copy', () => {
    const paymentAddress = 'tzsat1qz5y8dn3zhlhfrnw5s7aquxmgz9yvkyf7n3ryz4p7n8hpuc3jt0smc26q6d60k5pf63e6gmjxykauv29nuxewj3jzguxfwuk5xe7yzmdl3njjy';
    expect(getDecodeErrorCode(paymentAddress, 'signet')).toBe(ADDRESS_ERROR_CODES.IS_PAYMENT_ADDRESS);
    expect(validateReferralCode(paymentAddress, 'signet')).toBe('payment-address');
    expect(en.referral.paymentAddressError).toBe('This is a payment address, not a referral code');
    expect(zh.referral.paymentAddressError).toBe('这是收款地址，不是引荐码');
  });

  it('maps a mainnet payment address to the specific referral error copy', () => {
    const regtestAddress = 'rzsat1qz8qf03l85r52sny0g9l6wpvu08ztu8e5q6fwc26vkre4ngd64mzdvjsjc6ldrfwu6t5emdcg6d23806lqzq6d6m0t43lzu43fsg23pyx46lc7';
    const decodedAddress = decodeZsatAddress(regtestAddress, 'regtest');
    const paymentAddress = encodeZsatAddress({
      network: 'mainnet',
      ownerPk: decodedAddress.ownerPk,
      viewPk: decodedAddress.viewPkHex,
    });
    expect(paymentAddress.startsWith('zsat1')).toBe(true);
    expect(getDecodeErrorCode(paymentAddress, 'mainnet')).toBe(ADDRESS_ERROR_CODES.IS_PAYMENT_ADDRESS);
    expect(validateReferralCode(paymentAddress, 'mainnet')).toBe('payment-address');
  });

  it('recognises a rehearsal payment address on every network, and one of another network on the rehearsal', () => {
    const { ownerPk, viewPkHex: viewPk } = decodeZsatAddress('rzsat1qz8qf03l85r52sny0g9l6wpvu08ztu8e5q6fwc26vkre4n'
      + 'gd64mzdvjsjc6ldrfwu6t5emdcg6d23806lqzq6d6m0t43lzu43fsg23pyx46lc7', 'regtest');
    const rehearsal = encodeZsatAddress({ network: 'rehearsal', ownerPk, viewPk });
    expect(rehearsal.startsWith('pzsat1')).toBe(true);
    for (const network of ['mainnet', 'signet', 'regtest', 'rehearsal'] as const) {
      expect(validateReferralCode(rehearsal, network)).toBe('payment-address');
      expect(validateReferralCode(encodeZsatAddress({ network, ownerPk, viewPk }), 'rehearsal')).toBe('payment-address');
      const code = encodeReferralCode({ network, ownerPk, viewPk });
      expect(validateReferralCode(code, 'rehearsal')).toBe(network === 'rehearsal' ? null : 'invalid');
    }
  });

  // The btc-10pct MINT rule has no reward note without a referrer, so the rehearsal has no such address to show.
  it('has no no-referrer reward address on the rehearsal', () => {
    expect(getNoReferrerRewardAddress('rehearsal')).toBeNull();
    expect(getNoReferrerRewardAddress('regtest')).toMatch(/^rzsat1/);
  });

  it('passes a valid referral code and omits an empty referrer option', () => {
    const code = 'tzref1validcode';
    expect(mintReferrerOption(code)).toEqual({ referrerAddress: code });
    expect(mintReferrerOption('')).toEqual({});
  });

  it('selects the earliest MINT key index and breaks same-height ties by index', () => {
    expect(firstMintKeyIndex([
      { height: 12, mintKeyIndex: 8 },
      { height: 4, mintKeyIndex: 7 },
      { height: 4, mintKeyIndex: 2 },
    ])).toBe(2);
  });

  it('does not count reward entitlements without a MINT key index', () => {
    expect(firstMintKeyIndex([{ height: 3, entitlementIds: ['reward'], ownerPk: 'reward-owner' }])).toBeNull();
    expect(firstMintKeyIndex([])).toBeNull();
  });

  it('finds a claimed MINT in Map referrers despite empty entitlements', async () => {
    const [result] = await selectOwnReferralIdentities({ network: 'regtest', seedHex: '00',
      viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
      nextMintKeyIndex: 1, scanGapLimit: MINT_KEY_SCAN_GAP_LIMIT, entitlements: [],
      referrers: new Map([['1', { eligible: true }]]),
      deriveMintKey: async ({ keyIndex }) => ({ buyerPk: String(keyIndex + 1) }),
    });
    expect(result).toEqual({ keyIndex: 0, ownerPk: '1',
      code: 'rzref1qqqsqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqpc26q6d60k5pf63e6gmjxykauv29nuxewj3jzguxfwuk5xe7yzmd2n4k3w' });
  });

  it('skips an ineligible first key and accepts the second in object referrers', async () => {
    const input = { network: 'regtest' as const, seedHex: '00',
      viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
      nextMintKeyIndex: 2, scanGapLimit: MINT_KEY_SCAN_GAP_LIMIT, entitlements: [],
      deriveMintKey: async ({ keyIndex }: { keyIndex: number }) => ({ buyerPk: String(keyIndex + 1) }),
    };
    const [second] = await selectOwnReferralIdentities({ ...input,
      referrers: { '2': { eligible: true } } });
    expect(second).toEqual({ keyIndex: 1, ownerPk: '2',
      code: 'rzref1qqpqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqpc26q6d60k5pf63e6gmjxykauv29nuxewj3jzguxfwuk5xe7yzmdc6e729' });
    expect(await selectOwnReferralIdentities({ ...input, referrers: {} })).toEqual([]);
  });

  it('lists every eligible MINT key in index order when no MINT height is known', async () => {
    const derived: number[] = [];
    const input = { network: 'regtest' as const, seedHex: '00',
      viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
      nextMintKeyIndex: 4, scanGapLimit: MINT_KEY_SCAN_GAP_LIMIT, entitlements: [],
      referrers: { '1': { eligible: true }, '3': { eligible: true }, '4': { eligible: false } },
      deriveMintKey: async ({ keyIndex }: { keyIndex: number }) => {
        derived.push(keyIndex);
        return { buyerPk: String(keyIndex + 1) };
      },
    };
    const all = await selectOwnReferralIdentities(input);
    expect(all.map(({ keyIndex, ownerPk }) => [keyIndex, ownerPk])).toEqual([[0, '1'], [2, '3']]);
    expect(derived).toEqual([0, 1, 2, 3]);
  });

  it('finds an eligible BUY identity for a wallet that has never minted', async () => {
    const result = await selectOwnReferralIdentities({ network: 'regtest', seedHex: '00',
      viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
      nextMintKeyIndex: 0, scanGapLimit: MINT_KEY_SCAN_GAP_LIMIT,
      referrers: { '7': { eligible: true } },
      notes: [{ commitment: 'first', ownerPk: '7', spendKeyIndex: '6325168098907922289', spent: true }],
      deriveMintKey: async () => { throw new Error('no MINT key expected'); },
      deriveBuyKey: async () => ({ buyerPk: '7' }),
    });
    expect(result).toEqual([{ ownerPk: '7', keyIndex: '6325168098907922289', keySource: 'buy',
      code: 'rzref1qqrsqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqpc26q6d60k5pf63e6gmjxykauv29nuxewj3jzguxfwuk5xe7yzmdchm20n' }]);
  });

  it('rejects forged BUY note indexes and mismatched derived keys', async () => {
    const result = await selectOwnReferralIdentities({ network: 'regtest', seedHex: '00',
      viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
      nextMintKeyIndex: 0, scanGapLimit: MINT_KEY_SCAN_GAP_LIMIT,
      referrers: { '7': { eligible: true } },
      notes: [
        { commitment: 'a', ownerPk: '7', buyerKeyIndex: '01' },
        { commitment: 'too-large', ownerPk: '7', buyerKeyIndex: '18446744073709551616' },
        { commitment: 'b', ownerPk: '7', spendKeyIndex: '2' },
        { commitment: 'c', ownerPk: '7', buyerKeyIndex: '3' },
      ],
      deriveMintKey: async () => { throw new Error('no MINT key expected'); },
      deriveBuyKey: async ({ keyIndex }) => ({ buyerPk: keyIndex === '2' ? '8' : '7' }),
    });
    expect(result.map(({ ownerPk, keyIndex }) => [ownerPk, keyIndex])).toEqual([['7', '3']]);
  });
});

function getDecodeErrorCode(code: string, network: 'mainnet' | 'signet'): string | undefined {
  try {
    decodeReferralCode(code, network);
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}
