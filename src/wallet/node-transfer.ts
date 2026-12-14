import { decodeZsatAddress, nextViewKeyIndex } from 'zerosats-validator/consensus/browser';
import type { TransactionOperationStep, TransactionState } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { getActiveDerivedWallet } from './key-derivation';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from './view-key-indexes';
import { nodeWriteBackend } from './node-tx-backend';
import { loadWalletBrowser, type WalletBrowser } from './wallet-browser-loader';
import { proofBytes } from './proof-sources';
import { requirePositiveTransferAmount } from './transfer-amount-validation';
import {
  codedError,
  resolveSelectedInputs,
  sendAndFollow,
  splitCarrierFunding,
} from './node-transaction-shared';
import { transferRevealFunding } from './commit-change-reveal';
import type { ScannedNote, ScanCursor } from './scan-cursor';
import { builderUtxo } from './wallet-utxos';

type DerivedWallet = NonNullable<ReturnType<typeof getActiveDerivedWallet>>;
type TransferProofResult = Parameters<WalletBrowser['buildTransfer']>[0]['proofResult'];
type TransferStatusView = Parameters<WalletBrowser['buildTransfer']>[0]['statusView'];
type RevealConfig = {
  market: { carrier_commit_sats: number };
  transfer: { anchor_sats: number };
};
type TransferInput = { note: ScannedNote; spendSecret: string };
type TransferStepKind = 'MERGE' | 'SPEND';
import type { TransferRelayQuote } from './node-transfer-relay';
import { followNoteSpend, spentCommitments } from './pending-note-spends';
import { readSpendableWalletNotes } from './spendable-wallet-notes';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTransferOutput(value: unknown): value is TransferProofResult['outputs'][number] {
  if (!isRecord(value) || typeof value.scriptHex !== 'string') return false;
  return typeof value.sats === 'string' || typeof value.sats === 'number'
    || typeof value.amountSats === 'string' || typeof value.amountSats === 'number'
    || typeof value.sats === 'bigint' || typeof value.amountSats === 'bigint';
}

export function transferProofResult(value: unknown): TransferProofResult {
  if (!isTransferProofResult(value)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'the browser returned an invalid transfer proof');
  }
  return value;
}

function isTransferProofResult(value: unknown): value is TransferProofResult {
  return isRecord(value) && typeof value.payloadHex === 'string' && typeof value.hbody === 'string'
    && Array.isArray(value.outputs) && value.outputs.every(isTransferOutput);
}

export function transferStatusView(value: Record<string, unknown>): TransferStatusView {
  if (!isTransferStatusView(value)) {
    throw codedError('STATUS_VIEW_MISMATCH', 'node status view is missing its configuration');
  }
  return value;
}

function isTransferStatusView(value: Record<string, unknown>): value is TransferStatusView & { config: RevealConfig } {
  if (!isRecord(value.config) || !isRecord(value.config.market) || !isRecord(value.config.transfer)) return false;
  return Number.isSafeInteger(value.config.market.carrier_commit_sats)
    && Number(value.config.market.carrier_commit_sats) > 0
    && Number.isSafeInteger(value.config.transfer.anchor_sats)
    && Number(value.config.transfer.anchor_sats) > 0;
}

function noteAmountAtomic(note: ScannedNote): bigint {
  const amount = String(note.valueAtomic ?? note.value ?? '');
  if (!/^(0|[1-9][0-9]*)$/.test(amount)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned note amount is malformed');
  }
  return BigInt(amount);
}


export async function buildAndSignTransferStep(input: {
  inputs: TransferInput[];
  cursor: ScanCursor;
  derived: DerivedWallet;
  recipientAddress: string | null;
  transferAmountAtomic: bigint | null;
  recipientCredits?: number;
  confirmedFeeRate: number | undefined;
}) {
  const walletBrowser = await loadWalletBrowser();
  const noteTree = input.cursor.noteTree === null
    ? null
    : walletBrowser.createWalletNoteTree(input.cursor.noteTree);
  if (!noteTree) throw codedError('TRANSFER_NOTES_CHANGED', 'the local note tree is unavailable');
  const { backend } = await nodeWriteBackend('TRANSFER');
  const [rawStatusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(),
    backend.feeRate(input.confirmedFeeRate),
    backend.fundingUtxos(),
    readNodeWalletCursor(),
  ]);
  const statusView = transferStatusView(rawStatusView);
  const { carrier: carrierUtxo, funding: fundingUtxos } = splitCarrierFunding(
    utxos, statusView, fee.feeRateSatPerVb, cursor.listings,
  );
  const revealConfig: RevealConfig = {
    market: { carrier_commit_sats: Number(statusView.config.market.carrier_commit_sats) },
    transfer: { anchor_sats: Number(statusView.config.transfer?.anchor_sats) },
  };
  const { changeOutput, builderFunding } = await transferRevealFunding({
    walletBrowser, carrier: carrierUtxo, funding: fundingUtxos, config: statusView.config,
    transferConfig: revealConfig, feeRateSatVb: fee.feeRateSatPerVb,
  });
  const usedViewKeyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: input.derived.ownerPk });
  const changeViewKeyIndex = nextViewKeyIndex(usedViewKeyIndexes);
  const recipient = input.recipientAddress === null
    ? null : decodeZsatAddress(input.recipientAddress, ACTIVE_NETWORK);
  const proofResult = transferProofResult(await walletBrowser.createTransferProofInBrowser({
    inputs: input.inputs,
    noteTree,
    recipient: recipient === null ? null : { ownerPk: recipient.ownerPk, viewPkHex: recipient.viewPkHex },
    transferValueAtomic: input.transferAmountAtomic,
    ...(input.recipientCredits === undefined ? {} : { recipientCredits: input.recipientCredits }),
    seedHex: input.derived.seed,
    changeViewKeyIndex,
    usedViewKeyIndexes,
    extraOutputs: [changeOutput],
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
    verificationKey: statusView.proofKeys?.transfer,
  }));
  const draft = await walletBrowser.buildTransfer({
    proofResult,
    outputs: proofResult.outputs,
    ...builderFunding,
    carrierFundingUtxo: builderUtxo(carrierUtxo),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
    feeMode: 'self',
    ...(input.recipientCredits === undefined ? {} : { recipientCredits: input.recipientCredits }),
  });
  const signedPsbts = await backend.sign(draft.psbts, draft.signingPlan);
  return { backend, signedPsbts, changeViewKeyIndex };
}

export function nextPlan(notes: readonly ScannedNote[], amountAtomic: bigint, creditsNeeded = 0) {
  const walletBrowserPromise = loadWalletBrowser();
  const params = { notes, amountAtomic, creditsNeeded };
  return walletBrowserPromise.then((walletBrowser) => walletBrowser.selectNotes(params));
}

export function nextNodeViewKeyIndex(usedViewKeyIndexes: readonly number[]): number {
  return nextViewKeyIndex(usedViewKeyIndexes);
}

export async function buildNodeMergeStep(input: {
  inputs: TransferInput[];
  cursor: ScanCursor;
  derived: DerivedWallet;
  confirmedFeeRate: number | undefined;
}) {
  const transferAmountAtomic = input.inputs.reduce((total, note) => total + noteAmountAtomic(note.note), 0n);
  const { backend, signedPsbts, changeViewKeyIndex } = await buildAndSignTransferStep({
    inputs: input.inputs,
    cursor: input.cursor,
    derived: input.derived,
    recipientAddress: input.derived.address,
    transferAmountAtomic,
    confirmedFeeRate: input.confirmedFeeRate,
  });
  return { backend, signedPsbts, changeViewKeyIndex };
}

export function assertStepPlan(step: string, stepsAfterThis: number): asserts step is TransferStepKind {
  if ((step !== 'MERGE' && step !== 'SPEND') || !Number.isSafeInteger(stepsAfterThis) || stepsAfterThis < 0) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'validator returned an invalid transfer step plan');
  }
}

export async function *nodeTransfer(
  recipientAddress: string,
  amountAtomic: bigint,
  privacyMode: 'full' | 'semi',
  confirmedFeeRate: number | undefined,
  relay?: TransferRelayQuote,
): AsyncGenerator<TransactionState> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  requirePositiveTransferAmount(amountAtomic);
  if (privacyMode === 'full') {
    if (!relay) throw codedError('RELAY_QUOTE_REQUIRED', 'a full-private transfer needs a node quote');
    const { nodeRelayedTransfer } = await import('./node-transfer-relay');
    yield* nodeRelayedTransfer(derived, recipientAddress, amountAtomic, relay);
    return;
  }
  let stepNumber = 0;
  let totalSteps = 1;
  while (true) {
    const { cursor, notes: availableNotes } = await readSpendableWalletNotes(derived);
    const plan = await nextPlan(availableNotes, amountAtomic);
    assertStepPlan(plan.step, plan.stepsAfterThis);
    stepNumber += 1;
    totalSteps = Math.max(totalSteps, stepNumber + plan.stepsAfterThis);
    const selectedInputs = await resolveSelectedInputs(plan.inputs, availableNotes, derived, cursor.notes);
    const isMerge = plan.step === 'MERGE';
    const transferValueAtomic = isMerge
      ? selectedInputs.reduce((total, note) => total + noteAmountAtomic(note.note), 0n)
      : amountAtomic;
    const recipient = isMerge ? derived.address : recipientAddress;
    const { backend, signedPsbts, changeViewKeyIndex } = await buildAndSignTransferStep({
      inputs: selectedInputs,
      cursor,
      derived,
      recipientAddress: recipient,
      transferAmountAtomic: transferValueAtomic,
      confirmedFeeRate,
    });
    const operationStep: TransactionOperationStep = {
      kind: isMerge ? 'merge' : 'spend',
      number: stepNumber,
      total: totalSteps,
    };
    const recordChangeIndex = async () => {
      await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, changeViewKeyIndex);
    };
    yield* followNoteSpend(spentCommitments(selectedInputs), (onPossiblyBroadcast) => sendAndFollow(
      backend, signedPsbts, recordChangeIndex, operationStep, undefined, onPossiblyBroadcast));
    if (!isMerge) return;
  }
}

