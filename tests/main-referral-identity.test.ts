import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeReferralCode } from 'zerosats-validator/consensus/browser';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';

// One main referral code for the whole site, fixed whatever order the scan lists the wallet's identities in
// (CTO 2026-11-21: wallet 3 on signet has two registered identities and its main code switched between them).
const viewPk = NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex;
const payoutScriptHex = `5120${'11'.repeat(32)}`;
const buyIndex = '6325168098907922289';
// MINT key 0 derives owner 5; the BUY key derives owner 7.
const MINT_PK = '5';
const BUY_PK = '7';
const mocks = vi.hoisted(() => ({
  cursor: {} as Record<string, unknown>,
  referrers: {} as Record<string, unknown>,
}));

vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: () => ({
  seed: 'fixture-seed', ownerPk: 'wallet-owner', viewPk,
}) }));
vi.mock('../src/api/node-wallet-balance', () => ({ readNodeWalletCursor: async () => mocks.cursor }));
vi.mock('../src/api/node-data-source', () => ({ getNodeClient: async () => ({
  statusViewRaw: async () => ({ height: 90, referrers: mocks.referrers }),
}) }));
vi.mock('../src/wallet/wallet-status-view', () => ({ walletStatusView: (raw: unknown) => raw }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({ MINT_KEY_SCAN_GAP_LIMIT: 20 }) }));
vi.mock('../src/wallet/settlement-browser-loader', () => ({
  loadDeriveMintOneTimeKeyFromSeed: async () => async ({ keyIndex }: { keyIndex: number }) => ({
    buyerPk: String(5 + keyIndex),
  }),
  loadDeriveBuyerOneTimeKeyFromSeed: async () => async () => ({ buyerPk: '7' }),
}));

import { loadOwnReferralCode } from '../src/referral/load-own-referral-code';
import { selectMainReferralIdentity, selectOwnReferralIdentities } from '../src/referral/referral-code';

const codeOf = (ownerPk: string) => encodeReferralCode({ network: 'regtest', ownerPk, viewPk });
// MINT key 0 minted at height 30; BUY key buyIndex bought at height 20, then its note was listed (spent at 25) and
// left a change note at 25.
const buyNote = { commitment: 'buy', ownerPk: BUY_PK, buyerKeyIndex: buyIndex, kind: 'BUY', height: 20,
  spent: true, spentHeight: 25 };
const changeNote = { commitment: 'change', ownerPk: 'wallet-owner', height: 25, spent: false };
const bothRegistered = {
  [MINT_PK]: { eligible: true, payoutScriptHex, registrationHeight: 40 },
  [BUY_PK]: { eligible: true, payoutScriptHex, registrationHeight: 41 },
};

function useCursor(notes: Record<string, unknown>[]) {
  mocks.cursor = { nextMintKeyIndex: 1, entitlements: [{ height: 30, mintKeyIndex: 0 }], notes };
}

function stubStorage(): Map<string, string> {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  });
  return values;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('main referral identity', () => {
  it('keeps the earliest qualified of two registered identities, whatever the scan order', async () => {
    mocks.referrers = bothRegistered;
    for (const notes of [[buyNote, changeNote], [changeNote, buyNote]]) {
      useCursor(notes);
      const selected = await loadOwnReferralCode('regtest');
      expect(selected?.ownerPk).toBe(BUY_PK);
      expect(selected?.code).toBe(codeOf(BUY_PK));
      expect(selected?.identities.map((identity) => identity.ownerPk)).toEqual([BUY_PK, MINT_PK]);
    }
  });

  it('keeps a BUY identity after its note is spent', async () => {
    mocks.referrers = { [BUY_PK]: { eligible: true, payoutScriptHex, registrationHeight: 41 } };
    useCursor([buyNote, changeNote]);
    const selected = await loadOwnReferralCode('regtest');
    expect(selected).toMatchObject({ ownerPk: BUY_PK, keyIndex: buyIndex, keySource: 'buy',
      code: codeOf(BUY_PK), payoutScriptHex, registrationHeight: 41 });
  });

  it('picks the same main code in the loader as the shared selector does', async () => {
    mocks.referrers = { [MINT_PK]: { eligible: true }, [BUY_PK]: { eligible: true, payoutScriptHex } };
    useCursor([changeNote, buyNote]);
    const identities = await selectOwnReferralIdentities({
      network: 'regtest', seedHex: 'fixture-seed', viewPk, nextMintKeyIndex: 1, scanGapLimit: 20,
      entitlements: [{ height: 30, mintKeyIndex: 0 }], referrers: mocks.referrers, notes: [buyNote, changeNote],
      deriveMintKey: async ({ keyIndex }) => ({ buyerPk: String(5 + keyIndex) }),
      deriveBuyKey: async () => ({ buyerPk: '7' }),
    });
    const shared = selectMainReferralIdentity(identities, {
      pinnedOwnerPk: null,
      hasPayoutAddress: (identity) => identity.ownerPk === BUY_PK,
    });
    const loaded = await loadOwnReferralCode('regtest');
    expect(shared?.ownerPk).toBe(BUY_PK);
    expect(loaded?.ownerPk).toBe(shared?.ownerPk);
    expect(loaded?.code).toBe(shared?.code);
  });

  it('orders identities by qualification height and falls back to the earliest one without a payout address', () => {
    const identities = [
      { code: 'c-mint', ownerPk: MINT_PK, keyIndex: 0 },
      { code: 'c-buy', ownerPk: BUY_PK, keyIndex: '1', keySource: 'buy' as const },
    ];
    expect(selectMainReferralIdentity(identities, { pinnedOwnerPk: null, hasPayoutAddress: () => false })?.ownerPk)
      .toBe(MINT_PK);
    expect(selectMainReferralIdentity(identities, {
      pinnedOwnerPk: null, hasPayoutAddress: (identity) => identity.ownerPk === BUY_PK,
    })?.ownerPk).toBe(BUY_PK);
    expect(selectMainReferralIdentity([], { pinnedOwnerPk: null, hasPayoutAddress: () => true })).toBeNull();
  });

  it('keeps the main code this device showed after another identity registers, until site data is cleared', async () => {
    const stored = stubStorage();
    useCursor([buyNote, changeNote]);
    // Only the MINT key has a payout address: it is shown, and pinned.
    mocks.referrers = { [MINT_PK]: { eligible: true, payoutScriptHex }, [BUY_PK]: { eligible: true } };
    expect((await loadOwnReferralCode('regtest'))?.ownerPk).toBe(MINT_PK);
    const [tag] = [...stored.values()];
    expect(tag).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.size).toBe(1);
    // The earlier-qualified BUY key registers too: the fallback rule would now pick it, the pin keeps the MINT key.
    mocks.referrers = bothRegistered;
    expect((await loadOwnReferralCode('regtest'))?.ownerPk).toBe(MINT_PK);
    expect([...stored.values()]).toEqual([tag]);
    stored.clear();
    expect((await loadOwnReferralCode('regtest'))?.ownerPk).toBe(BUY_PK);
  });

  it('keeps a stored pin that names none of the identities read now instead of replacing it', async () => {
    const stored = stubStorage();
    useCursor([buyNote, changeNote]);
    mocks.referrers = { [MINT_PK]: { eligible: true, payoutScriptHex } };
    expect((await loadOwnReferralCode('regtest'))?.ownerPk).toBe(MINT_PK);
    const [tag] = [...stored.values()];
    // A read that misses the pinned MINT key shows the BUY key without moving the pin.
    mocks.referrers = { [BUY_PK]: { eligible: true, payoutScriptHex } };
    expect((await loadOwnReferralCode('regtest'))?.ownerPk).toBe(BUY_PK);
    expect([...stored.values()]).toEqual([tag]);
    mocks.referrers = bothRegistered;
    expect((await loadOwnReferralCode('regtest'))?.ownerPk).toBe(MINT_PK);
  });
});
