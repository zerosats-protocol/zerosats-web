// The checks of every node answer but /notes/scan and /market/lots (node-client-validation.ts), loaded with the first
// answer: they are not part of the first page load.
import * as consensusParams from 'zerosats-validator/consensus/params';
import {
  isSafeIntegerAtLeast,
  pick,
  requireHash,
  requireRecord,
  throwInvalid,
} from './node-validation-helpers';
import { requireFieldElement, withPathInErrors } from './node-client-validation';
export { checkNodeParams } from '../node/params-check';
import { validateStatus } from './node-status-validation';
import { validateParams, validateStatusView } from './node-wire-validation';
import { validateListingPresigs } from './node-listing-presigs-validation';
import { validateMarketPrice } from './node-market-price-validation';
import { validateExplorer } from './node-explorer-validation';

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
  if (path.startsWith('/explorer/')) return validateExplorer(path, value);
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
  if (row.referralMode !== undefined && typeof row.referralMode !== 'string') {
    throwInvalid('mint.stage.referralMode', 'must be a string');
  }
  const validated = { ...row, stages };
  const fields = ['height', 'mintSoldAtomic', 'soldShares', 'mintCloseHeight', 'stages', 'currentStage',
    'soldInCurrentStage', 'totalSold', ...(row.referralMode === undefined ? [] : ['referralMode'])];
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

