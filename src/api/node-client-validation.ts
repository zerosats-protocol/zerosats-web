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
import { validateStatus } from './node-status-validation';
import { validateParams, validateStatusView } from './node-wire-validation';
import { validateListingPresigs } from './node-listing-presigs-validation';
import { validateMarketPrice } from './node-market-price-validation';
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
function withPathInErrors<T>(path: string, check: () => T): T {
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

// Every answer but /notes/scan and /market/lots, which go through validateScanResponse and validateLotsResponse.
export function validateResponse(path: string, value: unknown): unknown {
  if (path.startsWith('/notes/scan')) throw new TypeError('/notes/scan answers are checked by validateScanResponse');
  if (path.startsWith('/market/lots')) throw new TypeError('/market/lots answers are checked by validateLotsResponse');
  return withPathInErrors(path, () => validateKnownResponse(path, value));
}

function validateKnownResponse(path: string, value: unknown): unknown {
  if (path === '/status') return validateStatus(value);
  if (path === '/params') return validateParams(value);
  if (/^\/listings\/[0-9a-f]{64}\/presigs$/.test(path)) return validateListingPresigs(path, value);
  if (path === '/market/price') return validateMarketPrice(value);
  if (path === '/mint/stage') return validateMintStage(value);
  if (path.startsWith('/merkle/path/')) return validateMerklePath(value);
  if (path.startsWith('/nullifiers/')) return validateNullifier(value);
  if (path.startsWith('/digests/')) return validateDigests(value);
  if (path === '/nodes') return validateNodeEndpoints(value);
  // Shape checked by buildStatusView/verifyStatusViewAgainstParams in the wallet (validator 08w ①).
  if (path === '/status-view') return validateStatusView(value);
  if (path === '/fees') return validateFees(value);
  if (path.startsWith('/buy-proof/') || path.startsWith('/state-proof')) return requireRecord(value, 'state proof');
  return validateRelay(value);
}

function validateMintStage(value: unknown) {
  const row = requireRecord(value, 'mint stage');
  if (!isSafeIntegerAtLeast(row.height, -1) || typeof row.mintSoldAtomic !== 'string'
    || !/^(0|[1-9][0-9]*)$/.test(row.mintSoldAtomic) || !isSafeIntegerAtLeast(row.soldShares)
    || !(row.mintCloseHeight === null || isSafeIntegerAtLeast(row.mintCloseHeight)) || !Array.isArray(row.stages)
    || !isSafeIntegerAtLeast(row.currentStage, 1) || !isSafeIntegerAtLeast(row.soldInCurrentStage)
    || !isSafeIntegerAtLeast(row.totalSold)) {
    throwInvalid('mint.stage', 'has invalid height, sold amount, close height, or stage counters');
  }
  const maximumStages = consensusParams.CONSENSUS_MINT_ECONOMICS.stageUnitPricesSatsPerZsat.length;
  if (row.stages.length !== maximumStages) {
    throwInvalid('mint.stage.stages', `must contain exactly ${maximumStages} entries`);
  }
  const stages = row.stages.map((item, index) => {
    const field = `mint.stage.stages[${index}]`;
    const stage = requireRecord(item, field);
    if (stage.stage !== index + 1 || !isSafeIntegerAtLeast(stage.priceSatsPerZsat)
      || !isSafeIntegerAtLeast(stage.priceSatsPerShare)) {
      throwInvalid(field, 'has invalid stage number or price fields');
    }
    return pick(stage, ['stage', 'priceSatsPerZsat', 'priceSatsPerShare']);
  });
  const validated = { ...row, stages };
  const fields = ['height', 'mintSoldAtomic', 'soldShares', 'mintCloseHeight', 'stages', 'currentStage',
    'soldInCurrentStage', 'totalSold'];
  return pick(validated, fields);
}
function validateMerklePath(value: unknown) {
  const row = requireRecord(value, 'merkle path');
  if (!isSafeIntegerAtLeast(row.height, -1) || !isSafeIntegerAtLeast(row.leafIndex) || !Array.isArray(row.pathElements)
    || !Array.isArray(row.pathIndices) || row.pathElements.length !== row.pathIndices.length
    || row.pathElements.length > 64 || typeof row.commitment !== 'string') {
    throwInvalid('merkle.path', 'has invalid height, leaf index, commitment, or path length');
  }
  requireResponseFieldElement(row.commitment, 'merkle.path.commitment');
  const pathElements = row.pathElements.map((element, index) => {
    const field = `merkle.path.pathElements[${index}]`;
    if (typeof element !== 'string') throwInvalid(field, 'must be a canonical decimal field element');
    requireResponseFieldElement(element, field);
    return element;
  });
  const pathIndices = row.pathIndices.map((index, itemIndex) => {
    if (index !== 0 && index !== 1) throwInvalid(`merkle.path.pathIndices[${itemIndex}]`, 'must be 0 or 1');
    return index;
  });
  if (typeof row.root !== 'string') throwInvalid('merkle.path.root', 'must be a field element');
  requireResponseFieldElement(row.root, 'merkle.path.root');
  return pick({ ...row, pathElements, pathIndices },
    ['height', 'commitment', 'leafIndex', 'pathElements', 'pathIndices', 'root']);
}
function validateNullifier(value: unknown) {
  const row = requireRecord(value, 'nullifier');
  if (!isSafeIntegerAtLeast(row.height, -1) || typeof row.nullifier !== 'string' || typeof row.spent !== 'boolean') {
    throwInvalid('nullifier', 'has invalid height, nullifier, or spent fields');
  }
  requireResponseFieldElement(row.nullifier, 'nullifier.nullifier');
  return pick(row, ['height', 'nullifier', 'spent']);
}
// GET /fees (validator 08w ④): whole-sat rates for 1, 3 and 6 block targets. MAX_FEE_RATE_SAT_VB is the wallet cap
// of validator params/wallet.mjs; it moves to that import once the dependency exports it.
const MAX_FEE_RATE_SAT_VB = 1_000;
const FEE_TARGET_BLOCKS = ['1', '3', '6'] as const;
function validateFees(value: unknown) {
  const targets = requireRecord(requireRecord(value, 'fees').targets, 'fees.targets');
  return {
    targets: Object.fromEntries(FEE_TARGET_BLOCKS.map((blocks) => {
      const row = requireRecord(targets[blocks], `fees.targets.${blocks}`);
      const rate = row.feeRateSatPerVb;
      if (!Number.isSafeInteger(rate) || (rate as number) < 1 || (rate as number) > MAX_FEE_RATE_SAT_VB
        || typeof row.estimated !== 'boolean') {
        throwInvalid(`fees.targets.${blocks}`, 'needs a whole feeRateSatPerVb within the wallet cap and estimated');
      }
      return [blocks, pick(row, ['feeRateSatPerVb', 'estimated'])];
    })),
  };
}
// GET /nodes: { height, nodes } with the API URLs staked nodes wrote into their DIGESTs. The URL policy (https) is
// checked by the caller.
export const MAX_NODE_ENDPOINTS = 1_000;
function validateNodeEndpoints(value: unknown) {
  const view = requireRecord(value, 'nodes');
  const nodes = view.nodes;
  if (!isSafeIntegerAtLeast(view.height, -1) || !Array.isArray(nodes) || nodes.length > MAX_NODE_ENDPOINTS) {
    throwInvalid('nodes', 'must carry a height and a short nodes array');
  }
  return nodes.map((entry, index) => {
    const row = requireRecord(entry, `nodes[${index}]`);
    if (typeof row.stakeId !== 'string' || row.stakeId.length === 0 || row.stakeId.length > 128
      || typeof row.apiUrl !== 'string' || row.apiUrl.length > 2_048 || !isSafeIntegerAtLeast(row.lastDigestHeight)) {
      throwInvalid(`nodes[${index}]`, 'has invalid stakeId, apiUrl, or lastDigestHeight fields');
    }
    return pick(row, ['stakeId', 'apiUrl', 'lastDigestHeight']);
  });
}
function validateDigests(value: unknown) {
  const row = requireRecord(value, 'digests');
  if (!isSafeIntegerAtLeast(row.height) || !(row.localRoot === null || typeof row.localRoot === 'string')
    || !Array.isArray(row.digests) || row.digests.length > 500) {
    throwInvalid('digests', 'has invalid height, localRoot, or more than 500 records');
  }
  if (row.localRoot !== null) requireHash(row.localRoot, 'digests.localRoot');
  const digests = row.digests.map((item, index) => {
    const field = `digests.digests[${index}]`;
    const digest = requireRecord(item, field);
    requireHash(digest.stakeTxid, `${field}.stakeTxid`);
    requireHash(digest.stateRoot, `${field}.stateRoot`);
    if (digest.height !== row.height || !isSafeIntegerAtLeast(digest.runningVersion)
      || Number(digest.runningVersion) > 0xffff
      || !(digest.matchesLocalRoot === null || typeof digest.matchesLocalRoot === 'boolean')) {
      throwInvalid(field, 'has invalid height, runningVersion, or matchesLocalRoot');
    }
    return pick(digest, ['height', 'stakeTxid', 'stateRoot', 'runningVersion', 'matchesLocalRoot']);
  });
  return { height: row.height, localRoot: row.localRoot, digests };
}
function validateRelay(value: unknown) {
  const row = requireRecord(value, 'relay');
  requireHash(row.txid, 'relay.txid');
  return pick(row, ['txid']);
}

function requireResponseFieldElement(value: string, field: string): string {
  try {
    return requireFieldElement(value, field);
  } catch {
    return throwInvalid(field, 'must be a canonical decimal field element');
  }
}

