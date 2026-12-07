import { describe, expect, it, vi } from 'vitest';
import { signPsbt } from '../src/server/regtest-signer';

describe('regtest wallet signer', () => {
  it('signs through walletprocesspsbt after confirming each address is wallet-owned', async () => {
    const rpc = vi.fn(async (...args: unknown[]) => {
      if (args[0] === 'getaddressinfo') return { ismine: true };
      if (args[0] === 'walletprocesspsbt') return { psbt: 'signed-psbt' };
      if (args[0] === 'decodepsbt') {
        return { inputs: [{ partial_signatures: { '02aa': 'signature' } }] };
      }
      if (args[0] === 'analyzepsbt') return { inputs: [{ has_utxo: true, next: 'finalizer' }] };
      throw new Error('unexpected RPC call');
    });
    const runtime = { firstWallet: 'zsat-web', rpc };
    const signedPsbt = await signPsbt.call(runtime, 'unsigned-psbt', [
      { index: 0, address: 'bcrt1mine' },
    ]);
    expect(signedPsbt).toBe('signed-psbt');
    expect(rpc).toHaveBeenNthCalledWith(1, 'getaddressinfo', 'bcrt1mine', 'zsat-web');
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'walletprocesspsbt',
      'unsigned-psbt',
      true,
      'ALL',
      true,
      false,
      'zsat-web',
    );
    expect(rpc).toHaveBeenNthCalledWith(3, 'decodepsbt', 'signed-psbt');
    expect(rpc).toHaveBeenNthCalledWith(4, 'analyzepsbt', 'signed-psbt');
  });

  it('rejects a signing input that Core does not recognize as wallet-owned', async () => {
    const rpc = vi.fn(async () => ({ ismine: false }));
    const runtime = { firstWallet: 'zsat-web', rpc };
    await expect(signPsbt.call(runtime, 'unsigned-psbt', [
      { index: 0, address: 'bcrt1other' },
    ])).rejects.toThrow('toSignInputs contains an input not owned by the wallet');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
