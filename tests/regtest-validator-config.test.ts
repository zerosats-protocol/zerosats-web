import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadRegtestValidatorConfig, regtestValidatorConfigPath, validatorConfig } from '../src/server/regtest-paths';

// The regtest-nodes-btc E2E runs its node and follower under "btc-10pct" with the values the validator's strict config
// check requires (e2e1/test/helpers/mint-referral-btc-fixture.mjs); every other run keeps the validator's own config.
describe('the regtest validator config', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('is the validator\'s own without a mode, and a btc-10pct copy in the run directory with one', async () => {
    const runRoot = await mkdtemp(join(tmpdir(), 'zsat-config-test-'));
    try {
      vi.stubEnv('ZSAT_E2E_MINT_REFERRAL_MODE', '');
      expect(regtestValidatorConfigPath(runRoot)).toBe(validatorConfig);
      const own = await loadRegtestValidatorConfig(runRoot);
      vi.stubEnv('ZSAT_E2E_MINT_REFERRAL_MODE', 'btc-10pct');
      const path = regtestValidatorConfigPath(runRoot);
      expect(path).toBe(join(runRoot, 'validator-config.json'));
      const btc = await loadRegtestValidatorConfig(runRoot);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(btc);
      expect(btc.mint).toMatchObject({ referral_mode: 'btc-10pct', zsat_atomic_per_share: 1_000_000_000_000,
        sats_per_share: 100_000 });
      expect(btc.referral.reward_atomic_zsat_per_share).toBe(0);
      expect({ ...btc, mint: own.mint, referral: own.referral }).toEqual(own);
      vi.stubEnv('ZSAT_E2E_MINT_REFERRAL_MODE', 'btc');
      expect(() => regtestValidatorConfigPath(runRoot)).toThrow(RangeError);
    } finally {
      await rm(runRoot, { recursive: true, force: true });
    }
  });
});
