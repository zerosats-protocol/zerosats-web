import { describe, expect, it } from 'vitest';
import { reconcileClaimSelectionAfterRefresh } from '../src/pages/ClaimPage';

describe('claim selection after refresh', () => {
  it('preserves an unchecked record after a failed refresh and selects only new records', () => {
    expect(reconcileClaimSelectionAfterRefresh(['mint-a', 'mint-b'],
      ['mint-a', 'mint-b', 'mint-c'], ['mint-a'])).toEqual(['mint-a', 'mint-c']);
  });
});
