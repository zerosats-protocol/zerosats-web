import { describe, expect, it, vi } from 'vitest';
import { buildPsbt } from 'zerosats-validator/wallet-api';
import type { WalletAdapter } from '../src/wallet/adapters';
import { prepareSigning, signPreparedPsbt } from '../src/wallet/psbt-confirmation';

function createTestPsbt(): string {
  return buildPsbt({
    inputs: [{
      txid: '11'.repeat(32),
      index: 0,
      witnessUtxo: { scriptHex: `0014${'22'.repeat(20)}`, amountSats: '10000' },
    }],
    outputs: [{ scriptHex: '51024e73', amountSats: '240' }],
  }).psbt;
}

describe('PSBT signing confirmation', () => {
  it('signs the exact PSBT that was described to the user', async () => {
    const psbtBase64 = createTestPsbt();
    const prepared = prepareSigning(psbtBase64, { network: 'regtest' });
    const signPsbt = vi.fn(async (signedPsbt: string) => `signed:${signedPsbt}`);
    const adapter: WalletAdapter = { id: 'regtest', connect: async () => ({ address: 'local' }), signPsbt };
    await signPreparedPsbt(adapter, prepared, { toSignInputs: [{ index: 0, address: 'bcrt1owner' }] });
    expect(prepared.outputs[0]).toMatchObject({ amountSats: '240', role: 'P2A' });
    expect(signPsbt).toHaveBeenCalledWith(psbtBase64, {
      toSignInputs: [{ index: 0, address: 'bcrt1owner' }],
    });
  });

  it('rejects a changed PSBT when the prior output description is reused', async () => {
    const prepared = prepareSigning(createTestPsbt(), { network: 'regtest' });
    const altered = { ...prepared, psbtBase64: `${prepared.psbtBase64}A` };
    const signPsbt = vi.fn(async () => 'signed');
    const adapter: WalletAdapter = { id: 'regtest', connect: async () => ({ address: 'local' }), signPsbt };
    await expect(signPreparedPsbt(adapter, altered, { toSignInputs: [{ index: 0, address: 'bcrt1owner' }] }))
      .rejects.toThrow('PSBT changed after its outputs were prepared for confirmation.');
    expect(signPsbt).not.toHaveBeenCalled();
  });
});
