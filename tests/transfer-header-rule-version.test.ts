import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildTransfer,
  buildUnstake,
  createTransferProofInBrowser,
  planProofCarrierCommit,
  setWalletNetwork,
} from 'zerosats-validator/wallet-browser';
import { walletStatusView } from '../src/wallet/wallet-status-view';
import { nodeAgreement } from '../src/wallet/payload-rule-version';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';

const validatorEntry = import.meta.resolve('zerosats-validator/wallet-browser');
const proofDirectory = new URL('../build/transfer2x2-referral/', validatorEntry);

// A synthetic note of 1,000 ZSAT owned by spend secret 123456789 (the signet STAKE gate's note).
const NOTE = {
  ownerPk: '7110303097080024260800444665787206606103183587082596139871399733998958991511',
  valueAtomic: '100000000000',
  credits: '0',
  rho: '5001',
  s: '91',
  commitment: '3921373035153494060264037642228378825149591160667526266349400560995297406139',
};
const SCRIPT = `0014${'ab'.repeat(20)}`;

// /status-view after H of a rule upgrade: the next block runs `ruleVersion` (2 after M9, 3 after the v3 upgrade).
function statusViewAfterUpgrade(ruleVersion = 2) {
  return walletStatusView({
    version: 1, network: 'regtest', height: 336_000, stateRoot: '7', mint: { mintStartHeight: 0 }, market: {},
    nodes: {}, referrers: [], referralBindings: [], ruleVersion, upgrade: { status: 'CURRENT', quietPeriod: false },
  } as never, 'regtest');
}

// Header bytes 5-6 of a payload: its rule version, little-endian (validator payload-envelope.mjs).
const headerRuleVersion = (payloadHex: string) => Buffer.from(payloadHex, 'hex').readUInt16LE(5);

// The site's two calls for a TRANSFER (node-transfer.ts): the in-browser proof, then buildTransfer.
async function buildTransferAfterUpgrade(statusView: Record<string, unknown>) {
  const carrierFundingUtxo = { txid: '92'.repeat(32), index: 0, scriptHex: SCRIPT, amountSats: '100000' };
  const commitPlan = planProofCarrierCommit({ carrierFundingUtxo, feeRateSatVb: 1, network: 'regtest' });
  const changeSats = BigInt(commitPlan.commitChangeSats) + BigInt(commitPlan.carrierSats) - 240n - 448n;
  const proofResult = await createTransferProofInBrowser({
    inputs: [{ note: NOTE, spendSecret: '123456789' }],
    leafCommitments: [NOTE.commitment],
    recipient: null,
    seedHex: 'a1'.repeat(32),
    changeViewKeyIndex: 1,
    extraOutputs: [{ sats: changeSats.toString(), scriptHex: SCRIPT }],
    wasm: await readFile(new URL('transfer2x2-referral_js/transfer2x2-referral.wasm', proofDirectory)),
    zkey: await readFile(new URL('transfer2x2-referral-local-test.zkey', proofDirectory)),
    verificationKey: (statusView.proofKeys as { transfer: unknown }).transfer,
  });
  return buildTransfer({
    proofResult,
    outputs: proofResult.outputs,
    fundingUtxos: [{ txid: '91'.repeat(32), index: 0, scriptHex: SCRIPT, amountSats: commitPlan.commitChangeSats }],
    carrierFundingUtxo,
    carrierSigningPubKeyHex: '93'.repeat(32),
    feeRateSatVb: 1,
    statusView,
    feeMode: 'self',
  } as never);
}

describe('a TRANSFER built after a rule upgrade', () => {
  beforeAll(() => setWalletNetwork('regtest'));

  // Fable review round 2, N1: the payload was encoded with version 1 when the proof was made, before buildTransfer
  // saw statusView.ruleVersion (validator cbb749bb4).
  it('carries the status view\'s rule version in its payload header, 2 and 3', async () => {
    for (const ruleVersion of [2, 3]) {
      const draft = await buildTransferAfterUpgrade(statusViewAfterUpgrade(ruleVersion));
      expect(draft.payloadHex.slice(0, 8)).toBe(Buffer.from('ZSAT').toString('hex'));
      expect(headerRuleVersion(draft.payloadHex)).toBe(ruleVersion);
    }
  }, 120_000);

  // The agreement this page attaches to every statusView (NodeTxBackend): the validator's builder refuses the same
  // trade this page does (SINGLE_NODE_COMPARED), with the same copy.
  it('is refused by the builder when only one of the nodes that answered could be compared', async () => {
    const statusView = { ...statusViewAfterUpgrade(), agreement: nodeAgreement(2, 1) };
    await expect(buildTransferAfterUpgrade(statusView))
      .rejects.toMatchObject({ code: 'NODE_AGREEMENT_NOT_TRADEABLE' });
    expect(getWalletErrorMessageKey('NODE_AGREEMENT_NOT_TRADEABLE'))
      .toBe(getWalletErrorMessageKey('SINGLE_NODE_COMPARED'));
  }, 60_000);
});

describe('an UNSTAKE built after a rule upgrade (W3, the real builder)', () => {
  beforeAll(() => setWalletNetwork('regtest'));

  it('carries the status view\'s rule version in its payload header', () => {
    // The validator's own UNSTAKE fixture (wallet-api-unstake.test.mjs): a stake signed by the generator point key.
    const stakeTxid = '11'.repeat(32);
    const sig = 'b3d29aeaa2ddfb0cfa0a7724a5daacda5d4589aa61b9c9d5b947a3e860666d33'
      + '3ad5bafe860074f31875bf55209c08b13d4c6749ea3dc22cf5253a3b56afd762';
    const carrierFundingUtxo = { txid: '55'.repeat(32), index: 0, scriptHex: SCRIPT, amountSats: '100000' };
    const commitPlan = planProofCarrierCommit({ carrierFundingUtxo, feeRateSatVb: 1, network: 'regtest' });
    const changeSats = BigInt(commitPlan.commitChangeSats) + BigInt(commitPlan.carrierSats) - 700n;
    for (const ruleVersion of [2, 3]) {
      const statusView = { ...statusViewAfterUpgrade(ruleVersion), nodes: { stakes: [{ stakeTxid,
        nodeSignPk: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798' }] } };
      const draft = buildUnstake({
        stakeTxid, sig, outputs: [{ sats: changeSats.toString(), scriptHex: SCRIPT }], fundingUtxos: [],
        revealFromCommitChange: true, carrierFundingUtxo, carrierSigningPubKeyHex: '66'.repeat(32), feeRateSatVb: 1,
        statusView,
      } as never) as { payloadHex: string };
      expect(headerRuleVersion(draft.payloadHex)).toBe(ruleVersion);
    }
  });
});

describe('the real builders in a browser, which has no Node Buffer', () => {
  beforeAll(() => setWalletNetwork('regtest'));

  // eda6bb80f's header check read the payload with Buffer.from, which threw in every browser: all transactions of the
  // M9 regtest E2E run failed with "Buffer is not defined" while vitest (Node) passed.
  it('builds an UNSTAKE with Buffer removed, as on the page', () => {
    const nodeBuffer = globalThis.Buffer;
    const stakeTxid = '11'.repeat(32);
    const carrierFundingUtxo = { txid: '55'.repeat(32), index: 0, scriptHex: SCRIPT, amountSats: '100000' };
    const commitPlan = planProofCarrierCommit({ carrierFundingUtxo, feeRateSatVb: 1, network: 'regtest' });
    const changeSats = BigInt(commitPlan.commitChangeSats) + BigInt(commitPlan.carrierSats) - 700n;
    const statusView = { ...statusViewAfterUpgrade(), nodes: { stakes: [{ stakeTxid,
      nodeSignPk: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798' }] } };
    Reflect.deleteProperty(globalThis, 'Buffer');
    try {
      const draft = buildUnstake({
        stakeTxid, sig: 'b3d29aeaa2ddfb0cfa0a7724a5daacda5d4589aa61b9c9d5b947a3e860666d33'
          + '3ad5bafe860074f31875bf55209c08b13d4c6749ea3dc22cf5253a3b56afd762',
        outputs: [{ sats: changeSats.toString(), scriptHex: SCRIPT }], fundingUtxos: [], revealFromCommitChange: true,
        carrierFundingUtxo, carrierSigningPubKeyHex: '66'.repeat(32), feeRateSatVb: 1, statusView,
      } as never) as { payloadHex: string };
      expect(draft.payloadHex.slice(10, 14)).toBe('0200');
    } finally {
      globalThis.Buffer = nodeBuffer;
    }
  });
});
