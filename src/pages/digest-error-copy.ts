import type { Translator } from './page-types';

// DIGEST lastError codes the node reports (validator ea63c4a28); their copy lives in statusPage.digest.errors.
const KNOWN_DIGEST_ERRORS = new Set([
  'DIGEST_FEE_CAP_EXCEEDED',
  'DIGEST_INSUFFICIENT_FUNDS',
  'DIGEST_INPUTS_SPENT',
  'DIGEST_REJECTED_BY_CONSENSUS',
  'DIGEST_REPLACEMENT_REJECTED',
  'DIGEST_RPC_ERROR',
  'DIGEST_RELAY_UNAVAILABLE',
  'DIGEST_STATE_PATH_INVALID',
  'STAKE_TXID_INVALID',
]);

// Unknown codes are shown as the node sent them.
export function getDigestErrorCopy(code: string, t: Translator): string {
  return KNOWN_DIGEST_ERRORS.has(code) ? t(`statusPage.digest.errors.${code}`) : code;
}
