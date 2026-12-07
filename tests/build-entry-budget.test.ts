import { describe, expect, it } from 'vitest';
import { assertEntryGzipBudget, entryGzipWarning } from '../scripts/entry-gzip-budget.mjs';

describe('production entry gzip budget', () => {
  it('accepts an entry exactly at the 60 KiB limit', () => {
    expect(assertEntryGzipBudget(60 * 1024)).toBe(60 * 1024);
  });

  it('rejects an entry above the 60 KiB limit with measured sizes', () => {
    expect(() => assertEntryGzipBudget(60 * 1024 + 1)).toThrow(
      'Entry gzip size 61441 bytes exceeds the 61440-byte budget.',
    );
  });

  it('warns above 60,000 bytes without failing the build', () => {
    expect(entryGzipWarning(60_000)).toBeNull();
    expect(entryGzipWarning(60_001)).toBe('Warning: entry gzip size 60001 bytes is over the 60000-byte warning line '
      + '(limit 61440 bytes); move code out of the first page load.');
    expect(assertEntryGzipBudget(60_001)).toBe(60_001);
  });
});
