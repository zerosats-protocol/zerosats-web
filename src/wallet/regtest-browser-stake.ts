// Regtest STAKE of MIN_STAKE_ATOMIC proven and built in the browser (createStakeProofInBrowser, buildStake). One or
// two notes may reach the stake; otherwise the wallet merges first, each merge a TRANSFER to itself. The node payout
// is a fresh address of the dev server's wallet and the node signing key is its carrier key.
import { marketParameters } from '../node/network-params';

const MIN_STAKE_ATOMIC = marketParameters('regtest').minimumStakeAtomic;
import { getRegtestSeedHex, republishRegtestStatus } from './regtest-client';
import {
  createPayoutScript,
  createSmallFunding,
  finalizeAndBroadcast,
  loadWalletContext,
  walletSigning,
  withoutAddress,
} from './regtest-browser-tx';
import { buildRegtestMerge, planNextStep } from './regtest-browser-transfer';
import { regtestWallet, type BrowserNote } from './regtest-wallet-state';
import { stakeRevealOutputs } from './proof-reveal-change';
import { proofBytes } from './proof-sources';
import { loadWalletBrowser } from './wallet-browser-loader';

const SMALL_FUNDING_SATS = 20_000n;

type PendingStake = {
  spentNotes: BrowserNote[];
  changeNote: Omit<BrowserNote, 'txid'>;
  changeViewKeyIndex: number;
  refundViewKeyIndex: number;
};

const pendingStakes = new Map<string, PendingStake>();

// The next step towards the stake: a merge (finalize with finalizeRegtestTransfer) or the STAKE itself.
export async function buildRegtestStake(usedViewKeyIndexes: number[]) {
  const { step, stepsAfterThis, inputs } = await planNextStep(MIN_STAKE_ATOMIC);
  if (step === 'MERGE') return { ...(await buildRegtestMerge(inputs, usedViewKeyIndexes)), step, stepsAfterThis };
  const context = await loadWalletContext();
  const funding = await createSmallFunding(SMALL_FUNDING_SATS);
  const [carrier] = context.fundingUtxos;
  type RevealConfig = Parameters<typeof stakeRevealOutputs>[0];
  const statusView = context.statusView as { config: RevealConfig } & Record<string, unknown>;
  const outputs = stakeRevealOutputs(statusView.config, withoutAddress(funding) as never, context.feeRateSatVb);
  const walletBrowser = await loadWalletBrowser();
  const proof: any = await walletBrowser.createStakeProofInBrowser({
    inputs: inputs.map(({ spendSecret, txid: _txid, ...note }) => ({ note, spendSecret })),
    leafCommitments: context.noteCommitments,
    seedHex: getRegtestSeedHex(),
    stakeAtomic: MIN_STAKE_ATOMIC,
    nodePayoutScriptHex: await createPayoutScript(),
    nodeSignPk: context.carrierSigningPubKeyHex,
    outputs,
    usedViewKeyIndexes,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
    verificationKey: (statusView.proofKeys as { stake?: unknown } | undefined)?.stake,
  });
  const draft = await walletBrowser.buildStake({
    ...proof,
    outputs,
    fundingUtxos: [withoutAddress(funding)],
    carrierFundingUtxo: withoutAddress(carrier),
    carrierSigningPubKeyHex: context.carrierSigningPubKeyHex,
    feeRateSatVb: context.feeRateSatVb,
    statusView,
  });
  const signing = walletSigning(draft);
  // The change note belongs to the first input's owner key (the circuit's ownerPk).
  const [owner] = inputs;
  pendingStakes.set(signing.draftId, {
    spentNotes: inputs,
    changeNote: {
      ownerPk: owner.ownerPk,
      spendSecret: owner.spendSecret,
      valueAtomic: String(proof.changeNote.value),
      credits: String(proof.changeNote.credits),
      rho: String(proof.changeNote.rho),
      s: String(proof.changeNote.s),
      commitment: String(proof.outputCommitments[0]),
    },
    changeViewKeyIndex: proof.changeViewKeyIndex,
    refundViewKeyIndex: proof.refundViewKeyIndex,
  });
  return {
    ...signing,
    step,
    stepsAfterThis,
    changeViewKeyIndex: proof.changeViewKeyIndex as number,
    refundViewKeyIndex: proof.refundViewKeyIndex as number,
  };
}

export async function finalizeRegtestStake(draftId: string, signedPsbts: string[]) {
  const pending = pendingStakes.get(draftId);
  if (!pending) throw new Error('unknown STAKE draft');
  const result = await finalizeAndBroadcast(signedPsbts);
  const { broadcast } = result;
  const txid = broadcast.txids.at(-1) as string;
  if (!broadcast.stakeTxids.includes(txid) || !broadcast.block.leaves.includes(pending.changeNote.commitment)) {
    throw new Error('STAKE replay did not record the stake and its change note');
  }
  pendingStakes.delete(draftId);
  regtestWallet.notes = regtestWallet.notes
    .filter((note) => !pending.spentNotes.includes(note))
    .concat(BigInt(pending.changeNote.valueAtomic) > 0n ? [{ ...pending.changeNote, txid }] : []);
  return {
    ...(republishRegtestStatus() ?? result),
    stake: {
      txid,
      height: broadcast.height,
      acceptedByReplay: true,
      stateRoot: broadcast.stateRoot,
      stakeAtomic: MIN_STAKE_ATOMIC.toString(),
      changeViewKeyIndex: pending.changeViewKeyIndex,
      refundViewKeyIndex: pending.refundViewKeyIndex,
    },
  };
}
