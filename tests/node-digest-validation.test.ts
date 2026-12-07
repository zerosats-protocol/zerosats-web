import { describe, expect, it } from 'vitest';
import { validateStatus } from '../src/api/node-status-validation';
import recordedStatus from './fixtures/node-api-regtest/status.json';

describe('node DIGEST status validation', () => {
  it('accepts a complete digest and drops an unknown state', () => {
    const fullDigest = {
      state: 'ready',
      lastError: null,
      lastAttemptHeight: 840_120,
      lastAcceptedHeight: 840_119,
      pendingTxid: 'd'.repeat(64),
      stakeTxid: 'e'.repeat(64),
    };
    const response = (digest: unknown) => validateStatus({ ...recordedStatus, digest });

    expect(response(fullDigest)).toMatchObject({ digest: fullDigest });
    expect(response({ ...fullDigest, state: 'future_state', lastAttemptHeight: 'bad' })).not.toHaveProperty('digest');
  });

  it('accepts the recovering state with its complete digest values', () => {
    const digest = {
      state: 'recovering',
      lastError: 'DIGEST_RPC_ERROR',
      lastAttemptHeight: 840_121,
      lastAcceptedHeight: 840_119,
      pendingTxid: null,
      stakeTxid: 'e'.repeat(64),
    };

    expect(validateStatus({ ...recordedStatus, digest })).toMatchObject({ digest });
  });

  it('keeps the fee_capped state and ignores digest fields it does not use', () => {
    const digest = {
      state: 'fee_capped', lastError: 'DIGEST_FEE_CAP_EXCEEDED', lastAttemptHeight: 840_121,
      lastAcceptedHeight: 840_119, pendingTxid: 'd'.repeat(64), stakeTxid: 'e'.repeat(64),
    };
    const validated = validateStatus({
      ...recordedStatus, digest: { ...digest, deadlineHeight: 840_263, blocksUntilDeadline: 140 },
    });
    expect(validated).toMatchObject({ digest });
    expect(validated.digest).not.toHaveProperty('deadlineHeight');
  });

  it('rejects a negative digest height', () => {
    const digest = {
      state: 'ready',
      lastError: null,
      lastAttemptHeight: -1,
      lastAcceptedHeight: null,
      pendingTxid: null,
      stakeTxid: null,
    };

    expect(() => validateStatus({ ...recordedStatus, digest })).toThrowError(expect.objectContaining({
      code: 'INVALID_RESPONSE',
    }));
  });
});
