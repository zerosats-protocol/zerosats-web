import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// E2E regtest-nodes-btc (12-08): a regtest build's MINT builder used the build's own regtest config ("zsat-note-v1")
// against nodes running "btc-10pct", and the validator's builder refused the view (MINT_REFERRAL_MODE_MISMATCH). On
// regtest the builders' config now follows the mode the agreed view reports, with the values of the validator's btc
// fixture (e2e1/test/helpers/mint-referral-btc-fixture.mjs).
vi.mock('virtual:zsat-network-params', () => ({ default: null }));
const { builderConfig } = await import('../src/wallet/wallet-status-view');

const regtest = JSON.parse(readFileSync('node_modules/zerosats-validator/config.json', 'utf8'));
const view = (referralMode?: string) => ({ mint: referralMode === undefined ? {} : { referralMode } });

describe('the builders\' config of a status view', () => {
  it('follows a regtest view in btc-10pct with the fixture\'s four values, and changes nothing else', () => {
    const btc = builderConfig(regtest, view('btc-10pct'), 'regtest');
    expect(btc.mint).toMatchObject({ referral_mode: 'btc-10pct', zsat_atomic_per_share: 1_000_000_000_000,
      sats_per_share: 100_000 });
    expect(btc.referral.reward_atomic_zsat_per_share).toBe(0);
    expect({ ...btc, mint: regtest.mint, referral: regtest.referral }).toEqual(regtest);
    expect(regtest.mint.referral_mode).toBeUndefined();
  });

  it('keeps the config for a view in its own mode, a view without a mode, and on a network with a fixed mode', () => {
    expect(builderConfig(regtest, view('zsat-note-v1'), 'regtest')).toBe(regtest);
    expect(builderConfig(regtest, view(), 'regtest')).toBe(regtest);
    expect(builderConfig(regtest, {}, 'regtest')).toBe(regtest);
    const signet = { ...regtest, protocol: { ...regtest.protocol, network: 'signet' } };
    expect(builderConfig(signet, view('btc-10pct'), 'signet')).toBe(signet);
  });
});
