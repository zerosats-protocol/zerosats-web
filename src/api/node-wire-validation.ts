import * as consensusParams from 'zerosats-validator/consensus/params';
import { isRecord, isSafeIntegerAtLeast, requireRecord, throwInvalid } from './node-validation-helpers';

function validateExpectedKind(value: unknown, expected: unknown, field: string): void {
  if (typeof expected === 'string') {
    if (typeof value !== 'string') throwInvalid(field, 'must be a string');
    return;
  }
  if (typeof expected === 'number') {
    if (!Number.isSafeInteger(value)) throwInvalid(field, 'must be a safe integer');
    return;
  }
  if (typeof expected === 'bigint') {
    if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) {
      throwInvalid(field, 'must be a canonical decimal string');
    }
    return;
  }
  if (typeof expected === 'boolean') {
    if (typeof value !== 'boolean') throwInvalid(field, 'must be a boolean');
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(value)) throwInvalid(field, 'must be an array');
    if (expected.length > 0) {
      value.forEach((item, index) => validateExpectedKind(item, expected[0], `${field}[${index}]`));
    }
    return;
  }
  if (isRecord(expected)) {
    if (!isRecord(value)) throwInvalid(field, 'must be an object');
    for (const [key, expectedValue] of Object.entries(expected)) {
      if (key in value) validateExpectedKind(value[key], expectedValue, `${field}.${key}`);
    }
  }
}

export function validateParams(value: unknown): Record<string, unknown> {
  const params = requireRecord(value, 'params');
  const expected = Object.fromEntries(Object.entries(consensusParams)
    .filter(([, entry]) => typeof entry !== 'function'));
  validateExpectedKind(params, expected, 'params');
  return params;
}

export function validateStatusView(value: unknown): Record<string, unknown> {
  const statusView = requireRecord(value, 'status view');
  if (statusView.height !== undefined && !isSafeIntegerAtLeast(statusView.height, -1)) {
    throwInvalid('status view.height', 'must be a safe integer at least -1');
  }
  if (statusView.market !== undefined && statusView.market !== null) {
    const market = requireRecord(statusView.market, 'status view market');
    for (const field of ['predictedListingHeight', 'currentRefHeight', 'previousRefHeight'] as const) {
      const height = market[field];
      if (height !== undefined && height !== null && !isSafeIntegerAtLeast(height)) {
        throwInvalid(`status view market.${field}`, 'must be null or a nonnegative safe integer');
      }
    }
    if (market.allowedRefHeights !== undefined && market.allowedRefHeights !== null
      && (!Array.isArray(market.allowedRefHeights) || market.allowedRefHeights.length > 500
      || !market.allowedRefHeights.every((height) => isSafeIntegerAtLeast(height)))) {
      throwInvalid('status view market.allowedRefHeights', 'must be an array of at most 500 safe integers');
    }
  }
  if (statusView.referrers !== undefined) validateReferrers(statusView.referrers);
  return statusView;
}

function validateReferrers(value: unknown): void {
  if (!Array.isArray(value) || value.length > 100_000) {
    throwInvalid('status view.referrers', 'must be a bounded array');
  }
  value.forEach((entry, index) => {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throwInvalid(`status view.referrers[${index}]`, 'must be an owner and record pair');
    }
    const referrer = requireRecord(entry[1], `status view.referrers[${index}][1]`);
    if (referrer.payoutSeq !== undefined
      && (typeof referrer.payoutSeq !== 'string' || !/^(0|[1-9][0-9]*)$/.test(referrer.payoutSeq))) {
      throwInvalid(`status view.referrers[${index}].payoutSeq`, 'must be a canonical decimal string');
    }
  });
}
