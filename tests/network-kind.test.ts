import { describe, expect, it } from 'vitest';
import { BITCOIN_ADDRESS_HRP, OFFICIAL_ORIGINS } from 'zerosats-validator/consensus/params';
import { explorerAddressUrl, explorerTxUrl } from '../src/format/explorer-tx-url';
import { mintParameters, mintStartHeight } from '../src/node/network-params';
import { parseNetwork } from '../src/node/network-config';
import { networkFingerprint } from '../src/node/network-fingerprint';
import { BITCOIN_CHAIN, hasMainnetRules } from '../src/node/network-kind';
import { payoutAddressTypes } from '../src/wallet/stake-address';
import { isTaprootAddress } from '../src/wallet/taproot-address';

const KEY_DATA = '0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';

describe('the rehearsal network', () => {
  it('names a Bitcoin chain for every network the validator knows', () => {
    expect(parseNetwork('rehearsal')).toBe('rehearsal');
    expect(Object.keys(BITCOIN_CHAIN).sort()).toEqual(Object.keys(OFFICIAL_ORIGINS).sort());
    expect(BITCOIN_ADDRESS_HRP.rehearsal).toBe(BITCOIN_ADDRESS_HRP[BITCOIN_CHAIN.rehearsal]);
  });

  it('runs on Bitcoin signet: its addresses and explorer pages', () => {
    expect(isTaprootAddress(`tb1p${KEY_DATA}`, 'rehearsal')).toBe(true);
    expect(isTaprootAddress(`bc1p${KEY_DATA}`, 'rehearsal')).toBe(false);
    expect(payoutAddressTypes('rehearsal')).toBe(payoutAddressTypes('signet'));
    expect(payoutAddressTypes('mainnet')).toContain('bc1p');
    const txid = 'ab'.repeat(32);
    expect(explorerTxUrl(txid, 'rehearsal')).toBe(`https://mempool.space/signet/tx/${txid}`);
    expect(explorerAddressUrl(`tb1p${KEY_DATA}`, 'rehearsal'))
      .toBe(`https://mempool.space/signet/address/tb1p${KEY_DATA}`);
  });

  it('has the mainnet rules and a start height that is null until it is set', () => {
    expect(['mainnet', 'signet', 'regtest', 'rehearsal'].filter((name) => hasMainnetRules(parseNetwork(name))))
      .toEqual(['mainnet', 'rehearsal']);
    expect(mintParameters('rehearsal')).toMatchObject({ durationBlocks: 1_008, mintReferralMode: 'btc-10pct',
      totalShares: mintParameters('mainnet').totalShares });
    const height = mintStartHeight('rehearsal');
    expect(height === null || (Number.isSafeInteger(height) && height > 0)).toBe(true);
    expect(networkFingerprint('rehearsal')).not.toBe(networkFingerprint('mainnet'));
  });
});
