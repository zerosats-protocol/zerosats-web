import { afterAll, describe, expect, it } from 'vitest';
import { demoExamplesSeeded, mockApi } from '../src/api/mock-api';

// Loading mock-api starts the lazy import of the demo example listings. This file finishes in a few milliseconds, so
// wait for that import: one still loading when the test environment is torn down fails the run
// (EnvironmentTeardownError).
afterAll(() => demoExamplesSeeded());

describe('mock referrer payout status', () => {
  it('returns deterministic registration status for the example codes', async () => {
    await expect(mockApi.getReferrerPayoutStatus('demo-referrer-registered'))
      .resolves.toBe('registered');
    await expect(mockApi.getReferrerPayoutStatus('  demo-referrer-registered  '))
      .resolves.toBe('registered');
    await expect(mockApi.getReferrerPayoutStatus('demo-referrer-unregistered'))
      .resolves.toBe('unregistered');
    await expect(mockApi.getReferrerPayoutStatus('unlisted-code'))
      .resolves.toBe('unknown');
  });
});
