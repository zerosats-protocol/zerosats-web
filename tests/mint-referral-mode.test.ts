import { describe, expect, it } from 'vitest';
import { NodeApiClient } from '../src/api/node-client';
import { allowedMintReferralModes, mintEconomics, mintReferralModeOf, networkMintReferralMode }
  from '../src/mint/referral-mode';

// Validator 5dad9c4d3: signet keeps the original MINT referral rule, mainnet runs "btc-10pct", regtest runs either.
describe('the MINT referral mode', () => {
  it('is fixed on signet and mainnet and selectable on regtest', () => {
    expect(networkMintReferralMode('signet')).toBe('zsat-note-v1');
    expect(networkMintReferralMode('mainnet')).toBe('btc-10pct');
    expect(networkMintReferralMode('regtest')).toBe('zsat-note-v1');
    expect(allowedMintReferralModes('signet')).toEqual(['zsat-note-v1']);
    expect(allowedMintReferralModes('mainnet')).toEqual(['btc-10pct']);
    expect(allowedMintReferralModes('regtest').sort()).toEqual(['btc-10pct', 'zsat-note-v1']);
  });

  it('follows a view, which a node before 5dad9c4d3 leaves without the field', () => {
    expect(mintReferralModeOf({}, 'signet')).toBe('zsat-note-v1');
    expect(mintReferralModeOf({ referralMode: 'zsat-note-v1' }, 'signet')).toBe('zsat-note-v1');
    expect(mintReferralModeOf({ referralMode: 'btc-10pct' }, 'signet')).toBeNull();
    expect(mintReferralModeOf({ referralMode: 'btc-10pct' }, 'regtest')).toBe('btc-10pct');
    expect(mintReferralModeOf({ referralMode: 'other' }, 'regtest')).toBeNull();
    expect(mintReferralModeOf(null, 'mainnet')).toBe('btc-10pct');
  });

  it('gives a btc-10pct share 10,000 ZSAT and no referral note', () => {
    expect(mintEconomics('btc-10pct')).toMatchObject({ zsatPerShare: 10_000n, referralRewardAtomicPerShare: 0n });
    expect(mintEconomics('zsat-note-v1').zsatPerShare).toBe(9_000n);
  });

  it('is kept from /mint/stage, which older nodes answer without it', async () => {
    const stage = { height: 5, mintSoldAtomic: '0', soldShares: 0, mintCloseHeight: null, currentStage: 1,
      soldInCurrentStage: 0, totalSold: 0,
      stages: Array.from({ length: 21 }, (_, index) => ({ stage: index + 1, priceSatsPerZsat: 10,
        priceSatsPerShare: 100_000 })) };
    const client = (body: unknown) => new NodeApiClient('http://node.test', { retryDelaysMs: [],
      fetcher: async () => new Response(JSON.stringify(body), { status: 200 }) });
    expect(await client({ ...stage, referralMode: 'btc-10pct' }).mintStage())
      .toMatchObject({ referralMode: 'btc-10pct' });
    expect(await client(stage).mintStage()).not.toHaveProperty('referralMode');
    await expect(client({ ...stage, referralMode: 7 }).mintStage()).rejects.toThrow();
  });
});
