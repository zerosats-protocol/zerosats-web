import { ACTIVE_NETWORK } from '../node/network';
import type { TransactionOperationStep, TransactionState } from '../api/types';
import { getActiveDerivedWallet } from './key-derivation';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from './view-key-indexes';
import { nodeWriteBackend } from './node-tx-backend';
import { loadWalletBrowser } from './wallet-browser-loader';
import { proofBytes } from './proof-sources';
import { stakeRevealFunding } from './commit-change-reveal';
import {
  codedError,
  resolveSelectedInputs,
  sendAndFollow,
  splitCarrierFunding,
} from './node-transaction-shared';
import { stakePayoutScriptHex } from './stake-address';
import type { ScannedNote, ScanCursor } from './scan-cursor';
import { builderUtxo } from './wallet-utxos';
import { selectStakeNotes } from './stake-planning';
import { minimumStakeForRuleVersion } from '../node/minimum-stake';
import { buildNodeMergeStep, nextNodeViewKeyIndex } from './node-transfer';
import { normalizeNodePublicKey } from './stake-node-public-key';
import { followNoteSpend, spentCommitments } from './pending-note-spends';
import { readSpendableWalletNotes } from './spendable-wallet-notes';

export async function *nodeStake(
  payoutAddress: string | undefined,
  nodePublicKey: string | undefined,
  chosenAtomic: bigint | undefined,
  confirmedFeeRate: number | undefined,
): AsyncGenerator<TransactionState> {
  const normalizedNodePublicKey = normalizeNodePublicKey(nodePublicKey);
  // Checked before any merge, and again for the STAKE itself in case the rule version changed in between.
  const amountAtomic = stakeAmountAtomic(chosenAtomic, (await nodeWriteBackend('STAKE')).rules.ruleVersion);
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const walletBrowser = await loadWalletBrowser();
  let stepNumber = 0;
  let totalSteps = 1;
  while (true) {
    const { cursor, notes } = await readSpendableWalletNotes(derived);
    const plan = selectStakeNotes(walletBrowser, notes, amountAtomic);
    if ((plan.step !== 'MERGE' && plan.step !== 'SPEND') || !Number.isSafeInteger(plan.stepsAfterThis)) {
      throw codedError('STAKE_NOTES_CHANGED', 'validator returned an invalid stake input plan');
    }
    const selectedInputs = await resolveSelectedInputs(plan.inputs, notes, derived, cursor.notes);
    const isMerge = plan.step === 'MERGE';
    stepNumber += 1;
    totalSteps = Math.max(totalSteps, stepNumber + plan.stepsAfterThis);
    if (isMerge) {
      const merge = await buildNodeMergeStep({
        inputs: selectedInputs,
        cursor,
        derived,
        confirmedFeeRate,
      });
      const recordMergeIndex = async () => {
        await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, merge.changeViewKeyIndex);
      };
      const mergeStep: TransactionOperationStep = { kind: 'merge', number: stepNumber, total: totalSteps };
      yield* followNoteSpend(spentCommitments(selectedInputs), (onPossiblyBroadcast) => sendAndFollow(
        merge.backend, merge.signedPsbts, recordMergeIndex, mergeStep, undefined, onPossiblyBroadcast));
      continue;
    }
    const { backend, signedPsbts, viewKeyIndexes } = await buildStakeStep({
      cursor, derived, selectedInputs, stakeAtomic: amountAtomic, walletBrowser, payoutAddress,
      nodePublicKey: normalizedNodePublicKey, confirmedFeeRate,
    });
    const operationStep: TransactionOperationStep = { kind: 'spend', number: stepNumber, total: totalSteps };
    const recordStakeIndexes = async () => {
      for (const keyIndex of viewKeyIndexes) {
        await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, keyIndex);
      }
    };
    yield* followNoteSpend(spentCommitments(selectedInputs), (onPossiblyBroadcast) => sendAndFollow(
      backend, signedPsbts, recordStakeIndexes, operationStep, undefined, onPossiblyBroadcast));
    return;
  }
}

// The amount to stake: the chosen one, or without a choice the minimum STAKE of the rule version the agreeing nodes
// report for the next block (what /status.stats.minimumStakeAtomic is computed from). Without a known minimum
// nothing is staked (AGENTS.md §10).
function stakeAmountAtomic(chosenAtomic: bigint | undefined, ruleVersion: number): bigint {
  const minimum = minimumStakeForRuleVersion(ACTIVE_NETWORK, ruleVersion);
  if (minimum === null) throw codedError('STAKE_MINIMUM_UNKNOWN', `no minimum stake for rule version ${ruleVersion}`);
  if (chosenAtomic !== undefined && chosenAtomic < minimum) {
    throw codedError('STAKE_AMOUNT_BELOW_MINIMUM', 'stake amount is below this network\'s minimum');
  }
  return chosenAtomic ?? minimum;
}

async function buildStakeStep(input: {
  cursor: ScanCursor;
  derived: NonNullable<ReturnType<typeof getActiveDerivedWallet>>;
  selectedInputs: Array<{ note: ScannedNote; spendSecret: string }>;
  stakeAtomic: bigint;
  walletBrowser: Awaited<ReturnType<typeof loadWalletBrowser>>;
  payoutAddress?: string;
  nodePublicKey: string;
  confirmedFeeRate: number | undefined;
}) {
  if (input.cursor.noteTree === null) {
    throw codedError('STAKE_NOTES_CHANGED', 'the local note tree is unavailable');
  }
  const { backend, rules } = await nodeWriteBackend('STAKE');
  stakeAmountAtomic(input.stakeAtomic, rules.ruleVersion);
  const [statusView, fee, utxos] = await Promise.all([
    backend.statusView(), backend.feeRate(input.confirmedFeeRate), backend.fundingUtxos(),
  ]);
  const payoutScriptHex = stakePayoutScriptHex(input.payoutAddress ?? '', ACTIVE_NETWORK);
  const { carrier, funding } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, input.cursor.listings);
  const context = statusView as {
    config: Parameters<typeof stakeRevealFunding>[0]['config'];
  } & Record<string, unknown>;
  const { outputs, builderFunding } = await stakeRevealFunding({
    walletBrowser: input.walletBrowser, operation: 'STAKE', carrier, funding, config: context.config,
    feeRateSatVb: fee.feeRateSatPerVb,
  });
  const usedViewKeyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: input.derived.ownerPk });
  const viewKeyIndex = nextNodeViewKeyIndex(usedViewKeyIndexes);
  const proof = await input.walletBrowser.createStakeProofInBrowser({
    inputs: input.selectedInputs,
    noteTree: input.walletBrowser.createWalletNoteTree(input.cursor.noteTree),
    seedHex: input.derived.seed,
    stakeAtomic: input.stakeAtomic,
    nodePayoutScriptHex: payoutScriptHex,
    nodeSignPk: input.nodePublicKey,
    outputs,
    usedViewKeyIndexes,
    changeViewKeyIndex: viewKeyIndex,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
    verificationKey: (statusView.proofKeys as { stake?: unknown } | undefined)?.stake,
  });
  const draft = await input.walletBrowser.buildStake({
    ...proof,
    // The proof result is typed as a plain record; the builder's type names the two fields it requires.
    stake: proof.stake,
    stakeProof: proof.stakeProof,
    outputs,
    ...builderFunding,
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
  });
  // The proof allocates two view key indexes, the change note's and the unstake refund's; both are used from now on,
  // as LIST records its change and refund indexes.
  const viewKeyIndexes = [proof.changeViewKeyIndex, proof.refundViewKeyIndex].map((keyIndex) => {
    if (!Number.isSafeInteger(keyIndex) || (keyIndex as number) < 1) {
      throw codedError('STAKE_NOTES_CHANGED', 'the stake proof returned an invalid view key index');
    }
    return keyIndex as number;
  });
  return { backend, signedPsbts: await backend.sign(draft.psbts, draft.signingPlan), viewKeyIndexes };
}
