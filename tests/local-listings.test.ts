import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  forgetRejectedLocalListings, mergeLocalListings, readLocalListings, rememberLocalListing,
} from '../src/wallet/local-listings';
import { getMessage, loadLocale } from '../src/i18n';

const network = 'regtest' as const;
const identity = { ownerPk: 'local-listing-seller' };
const id = 'ab'.repeat(32);
const pending = { id, amountAtomic: 2_000_000_000n, priceSatsPerZsat: 120n,
  lotCount: 2, status: 'pending' as const };

afterEach(() => vi.unstubAllGlobals());

describe('local listing visibility', () => {
  it('replaces the pending record with the scan result for the same txid', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    await rememberLocalListing(network, identity, pending);
    expect(await readLocalListings(network, identity)).toEqual([pending]);
    const scanned = { ...pending, status: 'open' as const };
    expect(await mergeLocalListings(network, identity, [scanned])).toEqual([scanned]);
    expect(await readLocalListings(network, identity)).toEqual([]);
  });

  it('forgets a pending listing whose LIST is in a scanned block without having become a listing', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const rejected = { ...pending, id: 'cd'.repeat(32) };
    const unconfirmed = { ...pending, id: 'ef'.repeat(32) };
    for (const listing of [pending, rejected, unconfirmed]) await rememberLocalListing(network, identity, listing);

    // The scan saw the first two transactions in blocks; only the first became one of the wallet's listings.
    const confirmedTxids = new Set([pending.id, rejected.id]);
    await forgetRejectedLocalListings(network, identity, confirmedTxids, new Set([pending.id]));
    expect((await readLocalListings(network, identity)).map((listing) => listing.id))
      .toEqual([pending.id, unconfirmed.id]);
  });

  it('has exact pending, waiting and listed labels in English and Chinese', async () => {
    await loadLocale('en');
    await loadLocale('zh-CN');
    expect(['presignPending', 'presignWaiting', 'presignDelivered']
      .map((key) => getMessage('en', `market.${key}`)))
      .toEqual(['Pending confirmation', 'Waiting to upload presignature', 'Listed']);
    expect(['presignPending', 'presignWaiting', 'presignDelivered']
      .map((key) => getMessage('zh-CN', `market.${key}`)))
      .toEqual(['待确认', '等待提交预签名', '已上架']);
  });
});
