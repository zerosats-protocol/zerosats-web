// Bounds for key-index lists the browser sends to the regtest dev server.
const MAX_USED_KEY_INDEXES = 10_000;

export function parseKeyIndexes(value: unknown, name: string): number[] {
  if (!Array.isArray(value) || value.length > MAX_USED_KEY_INDEXES
    || !value.every((index) => Number.isSafeInteger(index) && index >= 0)) {
    throw new TypeError(`${name} must be a list of key indexes`);
  }
  return value;
}
