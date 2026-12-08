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

// Next-version item 4: a failure on the generic copy says what went wrong; one with its own copy is not cluttered with
// the error's (English) message; and a balance too small for the carrier has its own code naming the sats it needs.
describe('the detail and code a failure shows', () => {
  it('carries the message of an error that falls back on the generic copy, cut at 300 characters', () => {
    expect(failedState(new TypeError('x is not a function'))).toEqual({ status: 'failed', reason: {
      code: 'TRANSACTION_NOT_SENT', messageKey: 'errors.transactionNotSent', detail: 'x is not a function' } });
    expect(failedState(Object.assign(new Error('odd'), { code: 'SOME_NEW_CODE' }))).toMatchObject({
      reason: { code: 'SOME_NEW_CODE', messageKey: 'errors.transactionNotSent', detail: 'odd' } });
    const long = failedState(new Error('y'.repeat(400)));
    expect(long.status === 'failed' && long.reason.detail?.length).toBe(300);
    expect(failedState(Object.assign(new Error('connect a wallet first'), { code: 'WALLET_NOT_CONNECTED' })))
      .toEqual({ status: 'failed', reason: { code: 'WALLET_NOT_CONNECTED', messageKey: 'errors.walletNotConnected' } });
  });

  it('names the sats a carrier needs when no wallet output is large enough', () => {
    const error = Object.assign(new Error('no output can fund the carrier'), { code: 'FUNDING_OUTPUT_TOO_SMALL',
      minimumSats: '50400', detail: 'Wallet UTXOs: 1; total: 30000 sats' });
    expect(failedState(error)).toEqual({ status: 'failed', reason: { code: 'FUNDING_OUTPUT_TOO_SMALL',
      messageKey: 'errors.fundingOutputTooSmall', detail: 'Wallet UTXOs: 1; total: 30000 sats',
      values: { minimumSats: '50,400' } } });
  });
});
