import { describe, expect, it } from 'vitest';
import { failedState } from '../src/wallet/node-transactions';

const insufficient = (extra: Record<string, unknown>) => Object.assign(new RangeError('not enough'), {
  code: 'INSUFFICIENT_FUNDS', ...extra,
});

describe('failed transaction reason for an insufficient balance', () => {
  it('names the missing sats from the validator (a number) and from our own planning (a string)', () => {
    expect(failedState(insufficient({ shortfallSats: 1234 }))).toEqual({ status: 'failed', reason: {
      code: 'INSUFFICIENT_FUNDS', messageKey: 'errors.insufficientFundsShort', values: { shortfallSats: '1234' },
    } });
    expect(failedState(insufficient({ shortfallSats: '586' }))).toEqual({ status: 'failed', reason: {
      code: 'INSUFFICIENT_FUNDS', messageKey: 'errors.insufficientFundsShort', values: { shortfallSats: '586' },
    } });
  });

  it('falls back to the message without an amount when the shortfall is missing or not a positive whole number', () => {
    for (const shortfallSats of [undefined, 0, -5, 1.5, Number.NaN, '0', '12x', 10 ** 17]) {
      expect(failedState(insufficient({ shortfallSats }))).toEqual({ status: 'failed', reason: {
        code: 'INSUFFICIENT_FUNDS', messageKey: 'errors.insufficientFunds',
      } });
    }
  });
});

describe('failed transaction reason when the user declines to sign', () => {
  const rejected = { status: 'failed', reason: { code: 'WALLET_REQUEST_REJECTED', messageKey: 'errors.walletRequestRejected' } };

  it('maps the numeric 4001 of UniSat and OKX and a string 4001', () => {
    expect(failedState(Object.assign(new Error('User rejected the request.'), { code: 4001 }))).toEqual(rejected);
    expect(failedState({ code: '4001', message: 'x' })).toEqual(rejected);
    expect(failedState({ code: 'ACTION_REJECTED' })).toEqual(rejected);
  });

  it('maps an uncoded error whose message names the rejection', () => {
    expect(failedState(new Error('User rejected the request'))).toEqual(rejected);
    expect(failedState(new Error('user canceled'))).toEqual(rejected);
  });

  it('keeps errors with their own codes and unrelated messages', () => {
    expect(failedState(Object.assign(new Error('user rejected'), { code: 'WALLET_LOCKED' })).status).toBe('failed');
    expect(failedState(Object.assign(new Error('x'), { code: 'WALLET_LOCKED' }))).toMatchObject({
      reason: { code: 'WALLET_LOCKED', messageKey: 'errors.walletLocked' },
    });
    expect(failedState(Object.assign(new Error('x'), { code: 4100 }))).toMatchObject({
      reason: { messageKey: 'errors.transactionNotSent' },
    });
  });
});
