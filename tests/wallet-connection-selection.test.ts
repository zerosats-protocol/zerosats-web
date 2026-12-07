import { describe, expect, it } from 'vitest';
import { chooseWalletConnection } from '../src/wallet/connection-selection';
import type { RegtestStatus } from '../src/wallet/regtest-client';

describe('wallet connection selection', () => {
  it('uses the connected regtest wallet in development', async () => {
    const status = createRegtestStatus({ connected: true, address: 'bcrt1q-regtest' });
    const connectRegtest = async () => status;

    await expect(chooseWalletConnection({
      isDev: true,
      isDemoBuild: true,
      connectRegtest,
    })).resolves.toEqual({ kind: 'regtest', status });
  });

  it.each([
    ['regtest is disconnected', async () => createRegtestStatus({ connected: false })],
    ['regtest request fails', async () => { throw new Error('regtest unavailable'); }],
  ])('falls back to the demo wallet in development when %s', async (_reason, connectRegtest) => {
    await expect(chooseWalletConnection({
      isDev: true,
      isDemoBuild: true,
      connectRegtest,
    })).resolves.toEqual({ kind: 'demo', address: 'demo-wallet-1' });
  });

  it('uses the demo wallet directly in a non-development demo build', async () => {
    const connectRegtest = async () => {
      throw new Error('preview must not request regtest');
    };

    await expect(chooseWalletConnection({
      isDev: false,
      isDemoBuild: true,
      connectRegtest,
    })).resolves.toEqual({ kind: 'demo', address: 'demo-wallet-1' });
  });
});

function createRegtestStatus(overrides: Partial<RegtestStatus> = {}): RegtestStatus {
  return {
    connected: false,
    address: null,
    secondAddress: null,
    height: 840_000,
    mintStartHeight: null,
    mintEndHeight: null,
    mintEnded: false,
    pending: 0,
    available: 0,
    ...overrides,
  };
}
