import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  REQUIRED_VALIDATOR_COMMIT,
  assertValidatorCommit,
  assertValidatorExports,
  missingValidatorExports,
} from '../scripts/validator-exports.mjs';

describe('validator export check before a build', () => {
  it('passes against the linked validator archive', async () => {
    await expect(assertValidatorExports()).resolves.toBeUndefined();
  });

  it('names every export an older validator lacks', () => {
    expect(missingValidatorExports('zerosats-validator/wallet-browser', { MINT_KEY_SCAN_GAP_LIMIT: 20 }))
      .toEqual(['VOUCHER_KEY_SCAN_GAP_LIMIT', 'referralBindingKeyFromScriptHex', 'resolveReferral',
        'UNSTAKE_DELAY_BLOCKS', 'checkPayoutScriptRole', 'P2A_MARKER_SATS', 'planProofCarrierCommit',
        'estimateProofCarrierRevealFee', 'prepareReferrerRegistrations', 'buildReferrerRegistrations',
        'MAX_REFERRER_REGISTRATIONS_PER_BATCH', 'MAX_REFUND_KEY_SCAN_RANGE', 'readAgreedMintReferral',
        'releaseUnsignedMintKeyIndex', 'markMintKeyIndexSigning']);
    expect(missingValidatorExports('zerosats-validator/scan-digests', {})).toEqual(['SCAN_ACC_VERSION',
      'scanAccSeed', 'nextScanAcc', 'scanAccOverBlocks', 'LOTS_DIGEST_VERSION', 'lotsDigest']);
  });

  it('refuses to build against a validator without the scan gap exports', async () => {
    await expect(assertValidatorExports(async () => ({ buildTransfer: () => null })))
      .rejects.toThrow(`older than validator ${REQUIRED_VALIDATOR_COMMIT}; missing zerosats-validator/wallet-browser: `
        + 'MINT_KEY_SCAN_GAP_LIMIT');
  });
});

describe('validator commit marker before a build', () => {
  const actualHash = '46c2f786ca3846b8a7c2036c9cef29122d4db3e3';

  async function archivePackage(marker?: string): Promise<string> {
    const archive = await mkdtemp(join(tmpdir(), 'validator-commit-gate-'));
    const validator = join(archive, 'e2e1');
    await mkdir(validator);
    if (marker !== undefined) await writeFile(join(archive, '.zsat-validator-commit'), marker);
    const packagePath = join(archive, 'zerosats-validator');
    await symlink(validator, packagePath);
    return packagePath;
  }

  it('refuses an archive of another commit than the one this source requires, even when WEB_VALIDATOR_REF matches it', async () => {
    const packagePath = await archivePackage(`${actualHash}\n`);
    await expect(assertValidatorCommit({ packagePath, expectedRef: '46c2f786c', requiredRef: 'b5f733fa4' }))
      .rejects.toThrow(`actual=${actualHash}, this source requires b5f733fa4`);
    await expect(assertValidatorCommit({ packagePath, expectedRef: '46c2f786c', requiredRef: '46c2f786c' }))
      .resolves.toBeUndefined();
  });

  it('accepts a matching nine-character prefix through a realpath link', async () => {
    const packagePath = await archivePackage(`${actualHash}\n`);
    await expect(assertValidatorCommit({ packagePath, expectedRef: '46c2f786c' })).resolves.toBeUndefined();
  });

  it('rejects a different commit and names both hashes', async () => {
    const packagePath = await archivePackage(actualHash);
    await expect(assertValidatorCommit({ packagePath, expectedRef: '20dd87dfb' }))
      .rejects.toThrow(`actual=${actualHash}, expected=20dd87dfb`);
  });

  it('rejects a matching prefix shorter than nine hex digits', async () => {
    const packagePath = await archivePackage(actualHash);
    await expect(assertValidatorCommit({ packagePath, expectedRef: '46c2f786' }))
      .rejects.toThrow(`actual=${actualHash}, expected=46c2f786`);
  });

  it('rejects an archive without the marker', async () => {
    const packagePath = await archivePackage();
    await expect(assertValidatorCommit({ packagePath, expectedRef: '46c2f786c' }))
      .rejects.toThrow('actual=missing, expected=46c2f786c');
  });

  it('rejects a missing expected ref and names the archive commit', async () => {
    const packagePath = await archivePackage(actualHash);
    await expect(assertValidatorCommit({ packagePath, expectedRef: undefined }))
      .rejects.toThrow(`actual=${actualHash}, expected=missing`);
  });
});
