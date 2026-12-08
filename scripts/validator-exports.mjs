// Exports the frontend reads from validator entries at run time (destructured from dynamic imports, so neither
// TypeScript nor Rollup reports a missing one). A build against an older validator archive would ship undefined
// values: 2026-11-09 a signet deploy built against 20dd87dfb left every wallet balance unread. The scan and referral
// names first appear in validator 46c2f786c, UNSTAKE_DELAY_BLOCKS in b6536ba41; 7be18c529 recognizes BUY notes that
// frontends up to 019860b issued to the wallet identity key; 533c4daea derives the BUY buyer key from the wallet seed;
// 827826efb adds the payout role preflight and a submission round limit for presignatures; 21d53ce6c exports the
// P2A marker amount, and BUY notes carry their unit price; planProofCarrierCommit and estimateProofCarrierRevealFee
// come with the single-UTXO reveals (4ef1da154, 3ae3943c2, 87893f1e0); c044de2d7 adds the batch referrer
// registrations; a28947a89 adds the scan v2 hashes (scanAcc, lotsDigest) and the state proof item text; ce9183040
// exports those hashes from the light ./scan-digests entry (SHA-256 only); ee703c35f adds the Node-only state root
// exports and recorded scan pages the tests use; 5dad9c4d3 adds the "btc-10pct" MINT referral (the mode table, the
// referral split and the multi-node referral read buildMint requires); 97a1c6855 lets a MINT draft stopped before
// signing give its key index back; 4c8da5089 checks the index again before holding it and gives it back when the
// check after the build throws; 3f17ec093 (what the signet nodes run since 12-08) gives a build on an index already
// handed to signing the code MINT_KEY_INDEX_USED.
import { readFile, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const REQUIRED_VALIDATOR_COMMIT = '3f17ec093';
export const REQUIRED_VALIDATOR_EXPORTS = Object.freeze({
  'zerosats-validator/wallet-browser': [
    'MINT_KEY_SCAN_GAP_LIMIT',
    'VOUCHER_KEY_SCAN_GAP_LIMIT',
    'referralBindingKeyFromScriptHex',
    'resolveReferral',
    'UNSTAKE_DELAY_BLOCKS',
    'checkPayoutScriptRole',
    'P2A_MARKER_SATS',
    'planProofCarrierCommit',
    'estimateProofCarrierRevealFee',
    'prepareReferrerRegistrations',
    'buildReferrerRegistrations',
    'MAX_REFERRER_REGISTRATIONS_PER_BATCH',
    // The refund-key scan window the stake lookup uses (own-stakes.ts), exported from 4c4694322.
    'MAX_REFUND_KEY_SCAN_RANGE',
    // The agreed referral facts a "btc-10pct" MINT is built from (5dad9c4d3).
    'readAgreedMintReferral',
    // A MINT draft's key index: given back before signing, or marked used when signing starts (97a1c6855).
    'releaseUnsignedMintKeyIndex',
    'markMintKeyIndexSigning',
  ],
  // Scan v2 (ce9183040): the scan accumulator the cursor keeps and the market lot digest, without the wallet bundle.
  'zerosats-validator/scan-digests': [
    'SCAN_ACC_VERSION',
    'scanAccSeed',
    'nextScanAcc',
    'scanAccOverBlocks',
    'LOTS_DIGEST_VERSION',
    'lotsDigest',
  ],
  // W1 BUY local verification (validator 7079c7298).
  'zerosats-validator/consensus/browser': [
    'verifyStateProof',
    'buyProofItemTexts',
    'provenLeavesToBuyView',
    'buyValidationContextFromProof',
    'validateMarketBuyPayment',
    'validateMultiListingBuyPayment',
    // The nullifier absence proof before a spend (a28947a89).
    'stateProofItemText',
  ],
});

export function missingValidatorExports(entry, moduleNamespace) {
  return (REQUIRED_VALIDATOR_EXPORTS[entry] ?? []).filter((name) => moduleNamespace[name] === undefined);
}

export async function assertValidatorExports(load = (entry) => import(entry)) {
  const missing = [];
  for (const entry of Object.keys(REQUIRED_VALIDATOR_EXPORTS)) {
    for (const name of missingValidatorExports(entry, await load(entry))) missing.push(`${entry}: ${name}`);
  }
  if (missing.length > 0) {
    throw new Error(`node_modules/zerosats-validator is older than validator ${REQUIRED_VALIDATOR_COMMIT}; `
      + `missing ${missing.join(', ')}. Link node_modules/zerosats-validator to a ${REQUIRED_VALIDATOR_COMMIT} `
      + 'or newer archive before building.');
  }
}

export async function assertValidatorCommit({
  packagePath = 'node_modules/zerosats-validator',
  expectedRef = process.env.WEB_VALIDATOR_REF,
  // A build also names the validator commit this source needs; an archive of another commit fails it.
  requiredRef = undefined,
} = {}) {
  const validatorPath = await realpath(packagePath);
  const markerPath = join(dirname(validatorPath), '.zsat-validator-commit');
  let actualHash;
  try {
    actualHash = (await readFile(markerPath, 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error(`Validator commit mismatch: actual=missing, expected=${expectedRef ?? 'missing'}; `
      + `missing ${markerPath}`);
  }
  if (!/^[0-9a-f]{40}$/u.test(actualHash)) {
    throw new Error(`Validator commit marker is invalid: actual=${actualHash}, expected=${expectedRef ?? 'missing'}`);
  }
  if (typeof expectedRef !== 'string' || !/^[0-9a-f]{9,40}$/u.test(expectedRef)
    || !actualHash.startsWith(expectedRef)) {
    throw new Error(`Validator commit mismatch: actual=${actualHash}, expected=${expectedRef ?? 'missing'}; `
      + 'WEB_VALIDATOR_REF must be a matching hexadecimal prefix of at least 9 characters');
  }
  if (requiredRef !== undefined && !actualHash.startsWith(requiredRef)) {
    throw new Error(`Validator commit mismatch: actual=${actualHash}, this source requires ${requiredRef}`);
  }
}
