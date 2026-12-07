import { describe, expect, it } from 'vitest';
import { walletSigning } from '../src/wallet/regtest-browser-tx';

describe('regtest wallet signing from the builder plan', () => {
  it('sends funding inputs to the wallet by address and carrier inputs to the carrier key, per PSBT', () => {
    const draft = walletSigning({
      psbts: ['commit', 'reveal'],
      signingPlan: [
        { psbtIndex: 0, inputIndex: 0, role: 'funding', address: 'bcrt1qfunding' },
        { psbtIndex: 1, inputIndex: 0, role: 'funding', address: 'bcrt1qchange' },
        { psbtIndex: 1, inputIndex: 2, role: 'carrier', address: null },
      ],
    });
    expect(draft.psbts).toEqual(['commit', 'reveal']);
    expect(draft.toSignInputs).toEqual([
      [{ index: 0, address: 'bcrt1qfunding' }],
      [{ index: 0, address: 'bcrt1qchange' }],
    ]);
    expect(draft.carrierInputIndexes).toEqual([[], [2]]);
    expect(draft.draftId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses a draft without a plan, or a funding input the plan gives no address', () => {
    expect(() => walletSigning({ psbts: ['commit'] })).toThrow('no signing plan');
    expect(() => walletSigning({
      psbts: ['commit'],
      signingPlan: [{ psbtIndex: 0, inputIndex: 3, role: 'funding', address: null }],
    })).toThrow('no address for input 3');
  });
});
