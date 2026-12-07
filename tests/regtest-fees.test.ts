import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { estimateRegtestFeeRate } from '../src/server/regtest-fees';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('regtest fee rate source', () => {
  it('does not start or query Core when no child exists', async () => {
    const rpc = vi.fn();

    await expect(estimateRegtestFeeRate(null, rpc)).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rounds Bitcoin Core sat/vB estimates up', async () => {
    const rpc = vi.fn().mockResolvedValue({ feerate: '0.00001001' });

    await expect(estimateRegtestFeeRate({} as ChildProcess, rpc)).resolves.toEqual({
      feeRateSatPerVb: 2,
      feeRateSource: 'regtest',
    });
  });

  it('logs the RPC error and uses the regtest fallback', async () => {
    const rpcError = new Error('estimatesmartfee unavailable');
    const rpc = vi.fn().mockRejectedValue(rpcError);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(estimateRegtestFeeRate({} as ChildProcess, rpc)).resolves.toEqual({
      feeRateSatPerVb: 1,
      feeRateSource: 'regtest',
    });
    expect(warning).toHaveBeenCalledWith(
      'Bitcoin Core estimatesmartfee failed; using the regtest fallback rate.',
      rpcError,
    );
  });
});
