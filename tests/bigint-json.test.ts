import { describe, expect, it } from 'vitest';
import { parseWithBigInt, stringifyWithBigInt } from '../src/api/bigint-json';

describe('JSON with BigInt values (regtest dev server and client)', () => {
  it('keeps BigInt values BigInt at any depth through a round trip', () => {
    const value = {
      statusView: { marketParameters: { minimumStakeAtomic: 10_000_000_000_000n, minimumNodes: 10 } },
      list: [1n, '1', 1],
      negative: -5n,
    };
    const revived = parseWithBigInt(stringifyWithBigInt(value)) as typeof value;
    expect(revived).toEqual(value);
    expect(typeof revived.statusView.marketParameters.minimumStakeAtomic).toBe('bigint');
    // The comparison a string would get wrong: '9' > '10' as strings.
    expect(revived.statusView.marketParameters.minimumStakeAtomic > 9_999_999_999_999n).toBe(true);
  });

  it('leaves ordinary objects and strings alone and rejects a malformed tag', () => {
    expect(parseWithBigInt('{"$bigint":"12","other":1}')).toEqual({ $bigint: '12', other: 1 });
    expect(parseWithBigInt('"123"')).toBe('123');
    expect(() => parseWithBigInt('{"$bigint":"1.5"}')).toThrow('malformed');
  });
});
