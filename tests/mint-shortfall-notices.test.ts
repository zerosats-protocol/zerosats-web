import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACTIVE_NETWORK } from '../src/node/network';
import { addMintReferralRecord, changeMintReferralRecord, MINT_SHORTFALL_EVENT } from '../src/wallet/mint-referral-records';

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('the notice of a MINT that bought less than was confirmed', () => {
  afterEach(() => vi.unstubAllGlobals());

  // It once stood on WalletPage alone, which only the regtest development pages show: no deployed site had it.
  it('stands where a deployed site shows it: the mint page, open or ended, and the wallet panel', () => {
    for (const path of ['pages/MintPage.tsx', 'components/MintEndedResults.tsx', 'components/WalletAccountPanel.tsx']) {
      expect(source(path), path).toContain('<MintShortfallNotices');
    }
  });

  it('is told when a shortfall is found and when a notice is closed, not when a txid becomes known', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    const wallet = { network: ACTIVE_NETWORK, ownerPk: '3' };
    const id = await addMintReferralRecord(wallet, { referrerPk: '7', expectedAtomic: '10' });
    await changeMintReferralRecord(wallet, id, { txid: 'a'.repeat(64) });
    expect(dispatchEvent).not.toHaveBeenCalled();
    await changeMintReferralRecord(wallet, id, { shortfall: { allocatedAtomic: '9', expectedAtomic: '10', reason: null } });
    await changeMintReferralRecord(wallet, id, null);
    expect(dispatchEvent.mock.calls.map(([event]) => event.type)).toEqual([MINT_SHORTFALL_EVENT, MINT_SHORTFALL_EVENT]);
  });
});
