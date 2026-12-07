import { describe, expect, it, vi } from 'vitest';

const verifier = vi.hoisted(() => ({ verify: vi.fn() }));
vi.mock('zerosats-validator/wallet-browser', () => ({
  verifyNodeUnstake: (...args: unknown[]) => verifier.verify(...args),
}));

const { normalizeUnstakeSignature, unstakeCliErrorCode, verifyUnstakeSignature } =
  await import('../src/wallet/unstake-signature');

describe('UNSTAKE signature handling', () => {
  it('trims whitespace and lowercases a valid 128-character signature', () => {
    const signature = 'AB'.repeat(64);
    expect(normalizeUnstakeSignature(` \n${signature} \t`)).toBe('ab'.repeat(64));
  });

  it.each([127, 129])('rejects a signature with %i characters', (length) => {
    expect(() => normalizeUnstakeSignature('a'.repeat(length))).toThrow(
      expect.objectContaining({ code: 'UNSTAKE_SIGNATURE_INVALID' }),
    );
  });

  it.each(['USAGE', 'STAKE_TXID_INVALID', 'NODE_SIGN_KEY_PERMISSIONS', 'NODE_SIGN_KEY_INVALID'])(
    'recognizes CLI error %s', (code) => {
      expect(unstakeCliErrorCode(` ${code} `)).toBe(code);
    },
  );

  it('rejects a well-formed signature when validator verification is false', async () => {
    verifier.verify.mockResolvedValue(false);
    await expect(verifyUnstakeSignature('ab'.repeat(32), 'cd'.repeat(64), 'ef'.repeat(32)))
      .rejects.toMatchObject({ code: 'UNSTAKE_SIGNATURE_INVALID' });
    expect(verifier.verify).toHaveBeenCalledWith('ab'.repeat(32), 'cd'.repeat(64), 'ef'.repeat(32));
  });

  it('accepts the normalized signature when validator verification is true', async () => {
    verifier.verify.mockResolvedValue(true);
    await expect(verifyUnstakeSignature('ab'.repeat(32), 'CD'.repeat(64), 'ef'.repeat(32)))
      .resolves.toBe('cd'.repeat(64));
  });

});
