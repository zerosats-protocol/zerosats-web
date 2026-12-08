import { writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const appRoot = process.cwd();

export const validator = resolve(appRoot, 'node_modules/zerosats-validator');
export const validatorConfig = resolve(validator, 'config.json');
// The validator's M4 v26 regtest chain, whose report holds the referral example.
export const referralFixture = resolve(validator, 'fixtures/m4-one-fifth-v26');
export const carrierAdapter = resolve(appRoot, 'scripts/regtest-carrier.py');

// ZSAT_E2E_MINT_REFERRAL_MODE=btc-10pct runs a regtest chain (its follower and node) under the "btc-10pct" MINT
// referral, mainnet's rule, with the values the validator's strict config check requires
// (e2e1/test/helpers/mint-referral-btc-fixture.mjs). Unset or "zsat-note-v1", the validator's own regtest config.
function btcReferralMode(): boolean {
  const mode = process.env.ZSAT_E2E_MINT_REFERRAL_MODE ?? '';
  if (mode === '' || mode === 'zsat-note-v1') return false;
  if (mode !== 'btc-10pct') throw new RangeError('ZSAT_E2E_MINT_REFERRAL_MODE must be zsat-note-v1 or btc-10pct');
  return true;
}

export function regtestValidatorConfigPath(runRoot: string): string {
  return btcReferralMode() ? join(runRoot, 'validator-config.json') : validatorConfig;
}

// The run's config, written into the run's directory when it differs from the validator's own.
export async function loadRegtestValidatorConfig(runRoot: string): Promise<any> {
  const config = JSON.parse(await readFile(validatorConfig, 'utf8'));
  if (!btcReferralMode()) return config;
  config.mint.referral_mode = 'btc-10pct';
  config.mint.zsat_atomic_per_share = 1_000_000_000_000;
  config.mint.sats_per_share = 100_000;
  config.referral.reward_atomic_zsat_per_share = 0;
  await writeFile(regtestValidatorConfigPath(runRoot), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return config;
}
