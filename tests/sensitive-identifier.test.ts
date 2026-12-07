import { describe, expect, it } from 'vitest';
import { formatSensitiveIdentifier } from '../src/format/sensitive-identifier';

describe('sensitive identifier display', () => {
  it('keeps eight characters at each end of long identifiers', () => {
    expect(formatSensitiveIdentifier(
      '24cd6bb2ad725527b652b81fb1d8fd62d92c5bd05b7f5317abce6f82a315e499',
    )).toBe('24cd6bb2…a315e499');
  });

  it('preserves identifiers that fit without truncation', () => {
    expect(formatSensitiveIdentifier('short-address')).toBe('short-address');
  });
});
