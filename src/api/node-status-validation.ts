// Validation of a node's /status answer: chain position, market opening state, protocol values and stats.
import {
  isSafeIntegerAtLeast,
  pick,
  requireHash,
  requireRecord,
  throwInvalid,
} from './node-validation-helpers';
import { validateUpgrade } from './node-upgrade';

const DIGEST_STATES = ['disabled', 'unavailable', 'no_stake', 'waiting', 'ready', 'sending', 'pending',
  'replacing', 'fee_capped', 'recovering', 'error'] as const;
const TXID_PATTERN = /^[0-9a-fA-F]{64}$/;

export function validateStatus(value: unknown): Record<string, unknown> {
  const view = requireRecord(value, 'status');
  if (typeof view.network !== 'string' || !view.network) throwInvalid('status.network', 'must be a nonempty string');
  if (!isSafeIntegerAtLeast(view.height, -1)) throwInvalid('status.height', 'must be a safe integer at least -1');
  if (!isSafeIntegerAtLeast(view.ruleVersion)) throwInvalid('status.ruleVersion', 'must be nonnegative');
  requireHash(view.stateRoot, 'status.stateRoot');
  const market = view.market === null ? null : validateMarketStatus(view.market);
  if (!(view.syncStoppedAtHeight === null || isSafeIntegerAtLeast(view.syncStoppedAtHeight))) {
    throwInvalid('status.syncStoppedAtHeight', 'must be null or a nonnegative safe integer');
  }
  // protocol is compared field by field with the built-in values by assertNodeStatusMatchesProtocol.
  const protocol = requireRecord(view.protocol, 'status.protocol');
  const stats = validateStatusStats(view.stats);
  const digest = validateDigestStatus(view.digest);
  // Kept as absent for a node built before rule version 2: excludeOutdatedNodes needs to tell it apart.
  const upgrade = validateUpgrade(view.upgrade);
  const validated: Record<string, unknown> = { ...view, market, protocol, stats, digest, upgrade };
  if (digest === undefined) delete validated.digest;
  if (upgrade === undefined) delete validated.upgrade;
  return pick(validated, ['network', 'height', 'ruleVersion', 'stateRoot', 'market', 'protocol', 'stats',
    'syncStoppedAtHeight', 'digest', 'upgrade']);
}
function validateDigestStatus(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  const digest = requireRecord(value, 'status.digest');
  if (typeof digest.state !== 'string' || !DIGEST_STATES.includes(digest.state as typeof DIGEST_STATES[number])) {
    return undefined;
  }
  for (const field of ['lastAttemptHeight', 'lastAcceptedHeight']) {
    if (!(digest[field] === null || isSafeIntegerAtLeast(digest[field]))) {
      throwInvalid(`status.digest.${field}`, 'must be null or a nonnegative safe integer');
    }
  }
  if (!(digest.lastError === null || typeof digest.lastError === 'string' && digest.lastError.length <= 200)) {
    throwInvalid('status.digest.lastError', 'must be null or a string of at most 200 characters');
  }
  for (const field of ['pendingTxid', 'stakeTxid']) {
    if (!(digest[field] === null || typeof digest[field] === 'string' && TXID_PATTERN.test(digest[field]))) {
      throwInvalid(`status.digest.${field}`, 'must be null or a 64-character hex txid');
    }
  }
  return pick(digest, ['state', 'lastError', 'lastAttemptHeight', 'lastAcceptedHeight', 'pendingTxid', 'stakeTxid']);
}
function validateStatusStats(value: unknown): Record<string, unknown> {
  const stats = requireRecord(value, 'status.stats');
  if (!isSafeIntegerAtLeast(stats.validNodeCount)) throwInvalid('status.stats.validNodeCount', 'must be nonnegative');
  if (stats.mintSoldAtomic !== undefined
    && (typeof stats.mintSoldAtomic !== 'string' || !/^(0|[1-9][0-9]*)$/.test(stats.mintSoldAtomic))) {
    throwInvalid('status.stats.mintSoldAtomic', 'must be a canonical decimal string');
  }
  for (const field of ['minimumStakeAtomic', 'minimumStakeZsat']) {
    if (stats[field] !== undefined && (typeof stats[field] !== 'string' || !/^(0|[1-9][0-9]*)$/.test(stats[field]))) {
      throwInvalid(`status.stats.${field}`, 'must be a canonical decimal string');
    }
  }
  if (stats.mintedShares !== undefined && !isSafeIntegerAtLeast(stats.mintedShares)) {
    throwInvalid('status.stats.mintedShares', 'must be a nonnegative safe integer');
  }
  for (const field of ['mintStartHeight', 'mintCloseHeight', 'marketOpenHeight', 'blocksUntilMarketOpen']) {
    if (!(stats[field] === null || isSafeIntegerAtLeast(stats[field]))) {
      throwInvalid(`status.stats.${field}`, 'must be null or a nonnegative safe integer');
    }
  }
  return pick(stats, ['mintStartHeight', 'mintCloseHeight', 'mintSoldAtomic', 'mintedShares', 'minimumStakeAtomic',
    'minimumStakeZsat', 'validNodeCount', 'marketOpenHeight', 'blocksUntilMarketOpen']);
}
function validateMarketStatus(value: unknown): Record<string, unknown> {
  const market = requireRecord(value, 'status.market');
  if (typeof market.open !== 'boolean') throwInvalid('status.market.open', 'must be boolean');
  if (typeof market.fallbackActive !== 'boolean') throwInvalid('status.market.fallbackActive', 'must be boolean');
  for (const field of ['validNodeCount', 'requiredNodes']) {
    if (!isSafeIntegerAtLeast(market[field])) throwInvalid(`status.market.${field}`, 'must be nonnegative');
  }
  if (!(market.fallbackHeight === null || isSafeIntegerAtLeast(market.fallbackHeight))) {
    throwInvalid('status.market.fallbackHeight', 'must be null or a nonnegative safe integer');
  }
  for (const field of ['openedAtHeight', 'candidateSinceHeight', 'opensAtHeight']) {
    if (!(market[field] === null || isSafeIntegerAtLeast(market[field]))) {
      throwInvalid(`status.market.${field}`, 'must be null or a nonnegative safe integer');
    }
  }
  return pick(market, ['open', 'openedAtHeight', 'validNodeCount', 'requiredNodes', 'fallbackActive', 'fallbackHeight',
    'candidateSinceHeight', 'opensAtHeight']);
}
