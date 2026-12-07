import { NodeApiError } from './node-client-errors';
import { MAX_LOTS_PER_PAGE } from './node-client-validation';

export function validateLotQuery(options: { minPrice?: number; maxPrice?: number; offset?: number; limit?: number }) {
  const minimumPrice = options.minPrice;
  const maximumPrice = options.maxPrice;
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 100;
  if ((minimumPrice !== undefined && !isValidUnitPrice(minimumPrice))
    || (maximumPrice !== undefined && !isValidUnitPrice(maximumPrice))
    || (minimumPrice !== undefined && maximumPrice !== undefined && minimumPrice > maximumPrice)
    || !Number.isSafeInteger(offset) || offset < 0 || offset > 2 ** 32
    || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LOTS_PER_PAGE) {
    throw new NodeApiError('INVALID_PARAMETER', 'market lots query exceeds node API bounds');
  }
}

function isValidUnitPrice(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= 2 ** 52;
}
