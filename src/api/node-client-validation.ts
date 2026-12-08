import * as consensusParams from 'zerosats-validator/consensus/params';
import { NodeApiError, loadSiteModule } from './node-client-errors';
import { waitingForStart } from './node-waiting-for-start';
import { mintStartHeight } from '../node/network-params';
import {
  isRecord,
  isSafeIntegerAtLeast,
  pick,
  requireDecimal,
  requireHash,
  requireRecord,
  throwInvalid,
} from './node-validation-helpers';
import { withTimeout } from '../with-timeout';

export { isSafeIntegerAtLeast, requireRecord } from './node-validation-helpers';

export function nodeSyncingError(
  path: string,
  value: unknown,
  status?: number,
  // The mint start height this build was made with (the validator's parameters).
  bundledStartHeight: number | null = mintStartHeight(),
): NodeApiError | null {
  if (path === '/status' && isRecord(value) && value.syncing === true) {
    return waitingForStart(value.progress, bundledStartHeight)
      ?? new NodeApiError('NODE_SYNCING', 'node is syncing with Bitcoin', status);
  }
  if (status === 503 && isRecord(value) && isRecord(value.error) && value.error.code === 'NODE_SYNCING') {
    return new NodeApiError('NODE_SYNCING', 'node is syncing with Bitcoin', status);
  }
  return null;
}

export const MAX_LOTS_PER_PAGE = 500;
export const MAX_SCAN_BLOCKS_PER_PAGE = 144;
export const MAX_RELAY_TX_HEX_CHARS = 800_000;
const FIELD_PATTERN = /^(0|[1-9][0-9]{0,77})$/;
export function requireFieldElement(value: string, label: string): string {
  if (!FIELD_PATTERN.test(value) || BigInt(value) >= consensusParams.BN254_SCALAR_MODULUS) {
    throw new NodeApiError('INVALID_PARAMETER', `${label} must be a canonical decimal field element`);
  }
  return value;
}
// Puts the path in front of an INVALID_RESPONSE's message, as every answer's check reports it.
export function withPathInErrors<T>(path: string, check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (error instanceof NodeApiError && error.code === 'INVALID_RESPONSE') {
      const field = error.field ?? 'response';
      throw new NodeApiError(error.code, `${path}: ${field}: ${error.message}`, error.status, field);
    }
    throw error;
  }
}

// /notes/scan answers are checked by node-scan-validation.ts, loaded with the first scan answer rather than with the
// page (it would take the entry bundle past its budget). The check finishes before the answer reaches the wallet. If
// the module cannot be loaded (offline, or an old file name gone after a deploy) the scan fails with
// SCAN_CHECK_UNAVAILABLE, nothing is used or recorded as scanned, and the next scan loads it again.
// A load that neither answers nor fails counts as failed after SCAN_CHECK_LOAD_TIMEOUT_MS, as the backup prompt's body
// does, so a scan (and the confirmation watcher waiting on one) is held up by at most that long.
type ScanChecks = typeof import('./node-scan-validation');
export type ScanChecksLoader = () => Promise<ScanChecks>;
export const SCAN_CHECK_LOAD_TIMEOUT_MS = 15_000;

// A loader that keeps the loaded module, and forgets a load that failed or timed out so the next scan tries again.
export function createScanChecksLoader(importChecks: () => Promise<ScanChecks>): ScanChecksLoader {
  let loaded: Promise<ScanChecks> | null = null;
  return () => {
    loaded ??= withTimeout(importChecks(), SCAN_CHECK_LOAD_TIMEOUT_MS, 'the scan page checks did not load in time')
      .catch((error: unknown) => {
        loaded = null;
        throw error;
      });
    return loaded;
  };
}
export const loadScanChecks = createScanChecksLoader(() => import('./node-scan-validation'));

export async function validateScanResponse(path: string, value: unknown, bytes: number | undefined,
  load: ScanChecksLoader = loadScanChecks): Promise<unknown> {
  let checks: ScanChecks;
  try {
    checks = await load();
  } catch {
    throw new NodeApiError('SCAN_CHECK_UNAVAILABLE', 'the scan page checks could not be loaded; the scan is retried');
  }
  return withPathInErrors(path, () => checks.validateScanAnswer(path, value, bytes));
}

// /market/lots answers are checked by checks loaded on first use: the first page load does not carry them (entry
// budget, CTO 2026-11-30). If the checks cannot be loaded, the read fails with SITE_MODULE_UNAVAILABLE: the node
// answered, and the page asks for a reload.
export const loadLotChecks = () => import('./node-market-lots-validation');
export async function validateLotsResponse(path: string, value: unknown): Promise<unknown> {
  const { validateLots } = await loadSiteModule(loadLotChecks);
  return withPathInErrors(path, () => validateLots(value));
}

// Every other answer is checked by node-response-validation.ts, loaded with the first answer rather than with the page
// (the per-path checks would take the entry bundle past its budget). If it cannot be loaded the read fails with
// SITE_MODULE_UNAVAILABLE: the node answered, and the page asks for a reload.
export const loadResponseChecks = () => import('./node-response-validation');
export async function validateNodeResponse(path: string, value: unknown): Promise<unknown> {
  const { validateResponse } = await loadSiteModule(loadResponseChecks);
  return validateResponse(path, value);
}
