import { describe, expect, it } from 'vitest';
import { canSubmitMint, isMintLocked } from '../src/mint/can-submit-mint';

describe('mint submission', () => {
  it('allows an open mint with a known fee and valid referral code', () => {
    const mintLocked = isMintLocked(true, false, 'open');
    expect(canSubmitMint(mintLocked, 1n, '')).toBe(true);
  });

  it('rejects a mint once the window closes', () => {
    const mintLocked = isMintLocked(true, true, 'open');
    expect(canSubmitMint(mintLocked, 1n, '')).toBe(false);
  });

  it('rejects a mint before the window opens', () => {
    const mintLocked = isMintLocked(true, false, 'waiting');
    expect(canSubmitMint(mintLocked, 1n, '')).toBe(false);
  });

  it('rejects an invalid referral code', () => {
    expect(canSubmitMint(false, 1n, 'invalid code')).toBe(false);
  });

  it('rejects an unavailable fee estimate', () => {
    expect(canSubmitMint(false, null, '')).toBe(false);
  });
});
