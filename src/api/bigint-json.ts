// JSON with BigInt values, for the regtest dev server and its browser client: a BigInt travels as {"$bigint": "123"}
// and is revived as a BigInt, so a value like marketParameters.minimumStakeAtomic is never compared as a string.
const TAG = '$bigint';
const DECIMAL = /^-?(0|[1-9][0-9]*)$/;

export function stringifyWithBigInt(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? { [TAG]: item.toString() } : item));
}

export function parseWithBigInt(text: string): unknown {
  return JSON.parse(text, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const entries = Object.entries(item as Record<string, unknown>);
    if (entries.length !== 1 || entries[0][0] !== TAG) return item;
    const digits = entries[0][1];
    if (typeof digits !== 'string' || !DECIMAL.test(digits)) throw new TypeError('malformed BigInt value in JSON');
    return BigInt(digits);
  });
}
