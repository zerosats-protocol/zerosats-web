import { describe, expect, it } from 'vitest';
import { nextRefreshDelay } from '../src/use-network-snapshot';

describe('network snapshot refresh schedule', () => {
  it('refreshes every 15 s while nodes answer and backs off to 2 min while they do not', () => {
    expect(nextRefreshDelay(0)).toBe(15_000);
    expect([1, 2, 3, 4, 5, 50].map(nextRefreshDelay)).toEqual([15_000, 30_000, 60_000, 120_000, 120_000, 120_000]);
  });
});
