import { describe, expect, it } from 'vitest';
import { getMintTotalSats } from '../src/fees/network-fee';

describe('P2A marker in a MINT', () => {
  it('counts the marker output in the mint total', () => {
    expect(getMintTotalSats(100_000n, 25_000n, 500n, 240n)).toBe(125_740n);
    expect(getMintTotalSats(100_000n, 25_000n, 500n)).toBe(125_500n);
  });
});
