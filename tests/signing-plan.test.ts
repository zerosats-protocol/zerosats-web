import { beforeAll, describe, expect, it, vi } from 'vitest';

// These tests use placeholder PSBTs; the carrier check on real PSBTs is tests/carrier-check.test.ts.
vi.mock('zerosats-validator/consensus/browser', async (importOriginal) => ({
  ...await importOriginal<typeof import('zerosats-validator/consensus/browser')>(),
  describePsbt: () => Object.assign([], { signingPlan: [] }),
}));
import { walletSigningInputs, type SigningPlanEntry } from '../src/wallet/signing-plan';
import { OkxAdapter, UnisatAdapter } from '../src/wallet/adapters';

// signBatch lazily imports both validator entries; preload them before test bodies hit the default 5 s timeout.
beforeAll(async () => {
  await Promise.all([
    import('zerosats-validator/consensus/browser'),
    import('zerosats-validator/wallet-browser'),
  ]);
}, 30_000);

const X_ONLY_KEY = 'cd'.repeat(32);
// BIP-341's unspendable "NUMS" key: every carrier output's internal key (the account's key is in the leaf).
const NUMS_KEY = '50929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac0';
const account = { address: 'tb1powner', xOnlyPublicKeyHex: X_ONLY_KEY, publicKeyHex: `02${X_ONLY_KEY}` };
const SIGHASH_DEFAULT = 0;
const SIGHASH_SINGLE_ANYONECANPAY = 0x83;
// "psbt\xff" in base64 and hex.
const PSBT_BASE64 = 'cHNidP8=';
const PSBT_HEX = '70736274ff';

const plan: SigningPlanEntry[] = [
  { psbtIndex: 0, inputIndex: 0, role: 'funding', address: 'tb1powner', sighashType: SIGHASH_DEFAULT,
    disableTweak: false },
  { psbtIndex: 1, inputIndex: 0, role: 'carrier', sighashType: SIGHASH_DEFAULT, tapLeafHashHex: 'ef'.repeat(32),
    tapInternalKeyHex: NUMS_KEY, disableTweak: true },
  { psbtIndex: 0, inputIndex: 0, role: 'anchor-presig', address: 'tb1powner', sighashType: SIGHASH_SINGLE_ANYONECANPAY,
    disableTweak: false },
];

describe('signingPlan to wallet toSignInputs (FRONTEND-NOTES 08w)', () => {
  it('signs funding by address and the carrier by public key with the untweaked signer', () => {
    expect(walletSigningInputs(plan, 0, account)).toEqual([
      { index: 0, address: 'tb1powner', sighashTypes: [0] },
    ]);
    expect(walletSigningInputs(plan, 1, account)).toEqual([
      { index: 0, publicKey: `02${X_ONLY_KEY}`, sighashTypes: [0], disableTweakSigner: true },
    ]);
  });

  it('maps anchor presignatures only when asked, by address with SINGLE|ANYONECANPAY', () => {
    expect(walletSigningInputs(plan, 0, account, ['anchor-presig'])).toEqual([
      { index: 0, address: 'tb1powner', sighashTypes: [0x83] },
    ]);
  });

  it('refuses funding inputs of another address', () => {
    expect(() => walletSigningInputs([{ ...plan[0], address: 'tb1pother' }], 0, account))
      .toThrow('another address');
  });

  it('hands the extensions PSBT hex and the inputs as mapped, and returns base64', async () => {
    const calls: unknown[] = [];
    const record = async (psbtHex: string, options: unknown) => {
      calls.push([psbtHex, options]);
      return PSBT_HEX;
    };
    const inputs = [...walletSigningInputs(plan, 0, account), ...walletSigningInputs(plan, 1, account)];
    const unisat = new UnisatAdapter({ requestAccounts: async () => [], signPsbt: record });
    const okx = new OkxAdapter({ connect: async () => [], signPsbt: record });
    expect(await unisat.signPsbt(PSBT_BASE64, { toSignInputs: inputs })).toBe(PSBT_BASE64);
    expect(await okx.signPsbt(PSBT_BASE64, { toSignInputs: inputs })).toBe(PSBT_BASE64);
    const expected = [PSBT_HEX, { autoFinalized: false, toSignInputs: inputs }];
    expect(calls).toEqual([expected, expected]);
  });
});

describe('LIST signing batch', () => {
  // commit (funding), reveal (carrier), two anchor presignatures; psbtIndex counts across the whole batch.
  const batchPlan: SigningPlanEntry[] = [
    { ...plan[0], psbtIndex: 0 },
    { ...plan[2], psbtIndex: 2 },
    { ...plan[2], psbtIndex: 3 },
  ];
  const batch = ['cHNidP8=', 'cHNidP8=', 'cHNidP8=', 'cHNidP8='];

  it('signs commit, reveal and every presignature in one wallet prompt, carrier with useTweakedSigner false', async () => {
    const calls: unknown[] = [];
    const unisat = new UnisatAdapter({
      requestAccounts: async () => [],
      signPsbts: async (psbts, options) => {
        calls.push(options.map((entry) => entry.toSignInputs));
        return psbts.map(() => '70736274ff00');
      },
    });
    const { signBatch } = await import('../src/wallet/signing-plan');
    expect(await signBatch(unisat, batch, batchPlan, account)).toEqual([
      'cHNidP8A', 'cHNidP8=', 'cHNidP8A', 'cHNidP8A',
    ]);
    expect(calls).toEqual([[
      [{ index: 0, address: 'tb1powner', sighashTypes: [0] }],
      [{ index: 0, address: 'tb1powner', sighashTypes: [0x83] }],
      [{ index: 0, address: 'tb1powner', sighashTypes: [0x83] }],
    ]]);
  });

  it('falls back to one prompt per PSBT when the wallet cannot sign a batch', async () => {
    let prompts = 0;
    const okx = new OkxAdapter({
      connect: async () => [],
      signPsbt: async (psbt) => {
        prompts += 1;
        return psbt;
      },
    });
    const { signBatch } = await import('../src/wallet/signing-plan');
    expect(await signBatch(okx, batch, batchPlan, account)).toEqual(batch);
    expect(prompts).toBe(3);
  });
});
