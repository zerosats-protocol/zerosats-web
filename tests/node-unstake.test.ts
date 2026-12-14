import { afterEach, describe, expect, it, vi } from 'vitest';
import { RULE_VERSION_1, RULE_VERSION_2, writeOperations, writeRules } from './helpers/node-write-backend';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  buildUnstake: vi.fn(),
  statusView: {
    config: { market: { carrier_commit_sats: 1000 } },
    nodes: { stakes: [{ stakeTxid: 'ab'.repeat(32), nodeSignPk: 'ef'.repeat(32), stakeAtomic: '10000000000000' }] },
  },
  utxos: [
    { txid: '01'.repeat(32), vout: 0, amountSats: '100000', scriptHex: '51', address: 'a', confirmedHeight: 1 },
    { txid: '02'.repeat(32), vout: 0, amountSats: '100000', scriptHex: '51', address: 'b', confirmedHeight: 1 },
  ],
}));

vi.mock('../src/wallet/unstake-signature', () => ({
  verifyUnstakeSignature: (...args: unknown[]) => mocks.verify(...args),
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '123', spendSecret: 'secret', seed: 'seed' }),
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => mocks.statusView,
    feeRate: async () => ({ feeRateSatPerVb: 1 }),
    fundingUtxos: async () => mocks.utxos,
    carrierSigningPubKeyHex: async () => 'cd'.repeat(32),
    sign: async () => ['signed'],
  }),
}));
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: async () => ({ listings: [] }),
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ buildUnstake: mocks.buildUnstake }),
}));
vi.mock('../src/wallet/proof-reveal-change', () => ({
  selectStakeRevealFundingOutput: () => ({
    outputs: [{ address: 'refund', amountSats: '99000', scriptHex: '51' }],
    fundingUtxo: mocks.utxos[1],
  }),
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  splitCarrierFunding: (utxos: unknown[]) => ({ carrier: utxos[0], funding: [utxos[1]] }),
  sendAndFollow: async function* () {},
}));

const { nodeUnstake } = await import('../src/wallet/node-unstake');
// The stake the confirmation shows it returns: the agreed record's 100,000 ZSAT.
const STAKE = 10_000_000_000_000n;

describe('nodeUnstake', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('builds nothing when the confirmed amount is not the agreed stake record\'s, or none was shown', async () => {
    for (const confirmed of [STAKE - 1n, undefined]) {
      await expect(nodeUnstake('ab'.repeat(32), 'cd'.repeat(64), confirmed, undefined).next())
        .rejects.toMatchObject({ code: 'UNSTAKE_TERMS_CHANGED' });
    }
    expect(mocks.buildUnstake).not.toHaveBeenCalled();
  });

  it('refuses an invalid signature before calling buildUnstake', async () => {
    mocks.verify.mockRejectedValueOnce(Object.assign(new Error('invalid'), {
      code: 'UNSTAKE_SIGNATURE_INVALID',
    }));
    await expect(nodeUnstake('ab'.repeat(32), 'cd'.repeat(64), STAKE, undefined).next())
      .rejects.toMatchObject({ code: 'UNSTAKE_SIGNATURE_INVALID' });
    expect(mocks.buildUnstake).not.toHaveBeenCalled();
  });

  it('passes the exact verified signature and stake txid to buildUnstake', async () => {
    const stakeTxid = 'ab'.repeat(32);
    const signature = 'cd'.repeat(64);
    mocks.verify.mockResolvedValueOnce(signature);
    mocks.buildUnstake.mockResolvedValueOnce({ psbts: [], signingPlan: [] });
    writeOperations.length = 0;
    await nodeUnstake(stakeTxid, signature, STAKE, undefined).next();
    expect(mocks.buildUnstake).toHaveBeenCalledWith(expect.objectContaining({
      stakeTxid,
      sig: signature,
    }));
    // The UNSTAKE payload is built only after the agreeing nodes' rule version is set (payload-rule-version.ts).
    expect(writeOperations).toEqual(['UNSTAKE']);
  });

  it('builds after H with the agreed status view at rule version 2, which sets the header version (W3)', async () => {
    writeRules.current = RULE_VERSION_2;
    try {
      const signature = 'cd'.repeat(64);
      mocks.verify.mockResolvedValueOnce(signature);
      mocks.buildUnstake.mockResolvedValueOnce({ psbts: [], signingPlan: [] });
      await nodeUnstake('ab'.repeat(32), signature, STAKE, undefined).next();
      const { statusView } = mocks.buildUnstake.mock.calls[0][0] as { statusView: Record<string, unknown> };
      expect([statusView.ruleVersion, statusView.upgrade]).toEqual([2, { status: 'CURRENT', quietPeriod: false }]);
      // The node's stakes still come from the same agreed view.
      expect(statusView.nodes).toEqual(mocks.statusView.nodes);
    } finally {
      writeRules.current = RULE_VERSION_1;
    }
  });
});
