import { afterEach, describe, expect, it, vi } from 'vitest';

// The validator's own tests cover the cryptography of describePsbt and the two carrier checks; this file covers how
// signing uses them: on the PSBT the wallet is about to sign, failing closed.
const X_ONLY = 'cd'.repeat(32);
const OTHER_KEY = 'ef'.repeat(32);
const NUMS_CONTROL_BLOCK = `c0${'50'.repeat(32)}`;

type DescribedInput = {
  role: 'funding' | 'carrier' | 'anchor-presig';
  tapLeafScriptHex?: string;
  controlBlockHex?: string;
  outputKeyHex?: string;
};
const state = vi.hoisted(() => ({ described: [] as DescribedInput[] }));

vi.mock('zerosats-validator/consensus/browser', () => ({
  describePsbt: () => Object.assign([], { signingPlan: state.described }),
}));
vi.mock('zerosats-validator/wallet-browser', () => ({
  // A NUMS spend: the control block carries the NUMS internal key.
  isNumsCarrierSpend: (controlBlockHex: string) => controlBlockHex === NUMS_CONTROL_BLOCK,
  // The leaf `<key> OP_CHECKSIG …` is locked to the given key.
  isCarrierLeafForPubkey: (leafHex: string, key: string) => leafHex.startsWith(`20${key}ac`),
}));

const { signBatch } = await import('../src/wallet/signing-plan');

const account = { address: 'bcrt1powner', xOnlyPublicKeyHex: X_ONLY, publicKeyHex: `02${X_ONLY}` };
const ownCarrier = { role: 'carrier' as const, tapLeafScriptHex: `20${X_ONLY}ac0063`,
  controlBlockHex: NUMS_CONTROL_BLOCK, outputKeyHex: 'ab'.repeat(32) };
// What the builder said it built: a carrier for this wallet.
const builderPlan = [{
  psbtIndex: 0, inputIndex: 0, role: 'carrier' as const, sighashType: 0, disableTweak: true,
  tapLeafScriptHex: ownCarrier.tapLeafScriptHex, controlBlockHex: NUMS_CONTROL_BLOCK, outputKeyHex: 'ab'.repeat(32),
}];

function walletThatSigns() {
  const signPsbt = vi.fn(async (psbt: string) => `${psbt}-signed`);
  return { adapter: { id: 'unisat' as const, connect: async () => ({ address: account.address }), signPsbt }, signPsbt };
}

async function expectRefused(described: DescribedInput[]) {
  state.described = described;
  const { adapter, signPsbt } = walletThatSigns();
  await expect(signBatch(adapter, ['cHNidP8='], builderPlan, account))
    .rejects.toMatchObject({ code: 'CARRIER_INPUT_INVALID' });
  expect(signPsbt).not.toHaveBeenCalled();
}

describe('carrier check on the PSBT before signing', () => {
  afterEach(() => {
    state.described = [];
  });

  it('signs when the PSBT carrier is a NUMS spend locked to this wallet', async () => {
    state.described = [{ role: 'funding' }, ownCarrier];
    const { adapter, signPsbt } = walletThatSigns();
    await expect(signBatch(adapter, ['cHNidP8='], builderPlan, account)).resolves.toEqual(['cHNidP8=-signed']);
    expect(signPsbt).toHaveBeenCalledTimes(1);
  });

  it('refuses a carrier that is not a NUMS spend', async () => {
    await expectRefused([{ ...ownCarrier, controlBlockHex: `c0${'11'.repeat(32)}` }]);
  });

  it('refuses a carrier leaf locked to another key', async () => {
    await expectRefused([{ ...ownCarrier, tapLeafScriptHex: `20${OTHER_KEY}ac0063` }]);
  });

  it('refuses a carrier without its leaf, control block or output key (fail closed)', async () => {
    await expectRefused([{ role: 'carrier', tapLeafScriptHex: ownCarrier.tapLeafScriptHex }]);
  });

  it('catches a PSBT changed after it was built, even when the builder plan looked right', async () => {
    // The builder plan above names this wallet's carrier; the PSBT about to be signed carries another key's leaf.
    await expectRefused([{ ...ownCarrier, tapLeafScriptHex: `20${OTHER_KEY}ac0063` }]);
  });

  it('leaves PSBTs without carrier inputs alone', async () => {
    state.described = [{ role: 'funding' }, { role: 'anchor-presig' }];
    const { adapter, signPsbt } = walletThatSigns();
    await expect(signBatch(adapter, ['cHNidP8='], builderPlan, account)).resolves.toEqual(['cHNidP8=-signed']);
    expect(signPsbt).toHaveBeenCalledTimes(1);
  });
});
