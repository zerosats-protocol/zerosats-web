import { resolve } from 'node:path';

const appRoot = process.cwd();

export const validator = resolve(appRoot, 'node_modules/zerosats-validator');
export const validatorConfig = resolve(validator, 'config.json');
// The validator's M4 v26 regtest chain, whose report holds the referral example.
export const referralFixture = resolve(validator, 'fixtures/m4-one-fifth-v26');
export const carrierAdapter = resolve(appRoot, 'scripts/regtest-carrier.py');
