import { describe, expect, it } from 'vitest';
import { decodeReferralCode, deriveReferralViewPk, encodeReferralCode } from 'zerosats-validator/consensus/browser';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import { selectOwnReferralIdentities, validateReferralCode } from '../src/referral/referral-code';

const viewPk = NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex;
const seedHex = '42'.repeat(32);
const codesOn = (network: 'mainnet' | 'rehearsal' | 'signet' | 'regtest') => selectOwnReferralIdentities({
  network, seedHex, viewPk, nextMintKeyIndex: 2, scanGapLimit: 20,
  referrers: { '1': { eligible: true }, '2': { eligible: true }, '7': { eligible: true } },
  notes: [{ commitment: 'first', ownerPk: '7', spendKeyIndex: '1', spent: true }],
  deriveMintKey: async ({ keyIndex }) => ({ buyerPk: String(keyIndex + 1) }),
  deriveBuyKey: async () => ({ buyerPk: '7' }),
});

describe('the viewing key inside a referral code', () => {
  it('is one per code where referrals are paid in bitcoin, never the key in the wallet address', async () => {
    for (const network of ['mainnet', 'rehearsal'] as const) {
      const keys = (await codesOn(network)).map(({ code }) => decodeReferralCode(code, network).viewPkHex);
      expect(keys).toEqual([deriveReferralViewPk({ seedHex, keySource: 'mint', keyIndex: 0 }),
        deriveReferralViewPk({ seedHex, keySource: 'mint', keyIndex: 1 }),
        deriveReferralViewPk({ seedHex, keySource: 'buy', keyIndex: '1' })]);
      expect(new Set([...keys, viewPk]).size).toBe(4);
    }
  });

  it('stays the wallet viewing key on signet and regtest, whose referral notes are encrypted to it', async () => {
    for (const network of ['signet', 'regtest'] as const) {
      const codes = await codesOn(network);
      expect(codes.map(({ code }) => code)).toEqual(['1', '2', '7'].map((ownerPk) =>
        encodeReferralCode({ network, ownerPk, viewPk })));
    }
  });

  it('still accepts a code that carries a wallet viewing key', () => {
    for (const network of ['mainnet', 'rehearsal', 'signet'] as const) {
      expect(validateReferralCode(encodeReferralCode({ network, ownerPk: '1', viewPk }), network)).toBeNull();
    }
  });
});
