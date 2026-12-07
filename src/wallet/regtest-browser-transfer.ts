// Regtest TRANSFER proven and built in the browser (createTransferProofInBrowser, buildTransfer) to the dev server's
// second test wallet, known here only by its ZSAT address. The wallet pays the fee itself (semi-private).
import { decodeZsatAddress } from 'zerosats-validator/consensus/browser';
import { getRegtestSeedHex, republishRegtestStatus } from './regtest-client';
import {
  createSmallFunding,
  finalizeAndBroadcast,
  loadWalletContext,
  walletSigning,
  withoutAddress,
} from './regtest-browser-tx';
import { regtestWallet, type BrowserNote } from './regtest-wallet-state';
import { parseTransferAmount, revealChangeOutput } from './proof-reveal-change';
import { proofBytes } from './proof-sources';
import { loadWalletBrowser } from './wallet-browser-loader';

const SMALL_FUNDING_SATS = 20_000n;

type OutputNote = Omit<BrowserNote, 'spendSecret' | 'txid'>;
type PendingTransfer = { spentNotes: BrowserNote[]; outputNotes: OutputNote[]; changeViewKeyIndex: number };
export type TransferStep = 'SPEND' | 'MERGE';

const pendingTransfers = new Map<string, PendingTransfer>();

// selectNotes plans one transaction at a time: SPEND (one or two notes reach the amount) or MERGE (two notes into
// one of the wallet's own, then plan again).
export async function planNextStep(valueAtomic: bigint) {
  const walletBrowser = await loadWalletBrowser();
  const plan = walletBrowser.selectNotes({
    notes: regtestWallet.notes.map((note) => ({ ...note, spent: false })),
    amountAtomic: valueAtomic,
  });
  const inputs = plan.inputs.map((input) => {
    const note = regtestWallet.notes.find((candidate) => candidate.commitment === String(input.commitment));
    if (!note) throw new Error('selectNotes chose a note this wallet does not hold');
    return note;
  });
  return { step: plan.step as TransferStep, stepsAfterThis: plan.stepsAfterThis, inputs };
}

// Builds the next transaction towards sending amountZsat: the TRANSFER itself, or a merge the guided flow signs first.
export async function buildRegtestTransfer(amountZsat: string, usedViewKeyIndexes: number[]) {
  const totalAtomic = regtestWallet.notes.reduce((total, note) => total + BigInt(note.valueAtomic), 0n);
  if (totalAtomic === 0n) throw new Error('claim before transferring');
  const transferValueAtomic = parseTransferAmount(amountZsat, totalAtomic);
  const { step, stepsAfterThis, inputs } = await planNextStep(transferValueAtomic);
  const draft = await buildProvenTransfer({
    inputs,
    transferValueAtomic: step === 'MERGE' ? null : transferValueAtomic,
    usedViewKeyIndexes,
  });
  return { ...draft, step, stepsAfterThis };
}

// A merge of two notes into one of the wallet's own (a TRANSFER with no recipient), finalized by
// finalizeRegtestTransfer like any TRANSFER.
export function buildRegtestMerge(inputs: BrowserNote[], usedViewKeyIndexes: number[]) {
  return buildProvenTransfer({ inputs, transferValueAtomic: null, usedViewKeyIndexes });
}

// transferValueAtomic null merges the inputs; otherwise that value goes to the second test wallet.
async function buildProvenTransfer(options: {
  inputs: BrowserNote[];
  transferValueAtomic: bigint | null;
  usedViewKeyIndexes: number[];
}) {
  const { inputs, transferValueAtomic, usedViewKeyIndexes } = options;
  const context = await loadWalletContext();
  const recipient = decodeZsatAddress(context.secondWalletAddress, 'regtest');
  const funding = await createSmallFunding(SMALL_FUNDING_SATS);
  const [carrier] = context.fundingUtxos;
  type RevealConfig = Parameters<typeof revealChangeOutput>[0];
  const statusView = context.statusView as { config: RevealConfig } & Record<string, unknown>;
  const changeOutput = revealChangeOutput(statusView.config, withoutAddress(funding) as never, context.feeRateSatVb);
  const walletBrowser = await loadWalletBrowser();
  const proofResult: any = await walletBrowser.createTransferProofInBrowser({
    inputs: inputs.map(({ spendSecret, txid: _txid, ...note }) => ({ note, spendSecret })),
    leafCommitments: context.noteCommitments,
    recipient: transferValueAtomic === null ? null : { ownerPk: recipient.ownerPk, viewPkHex: recipient.viewPkHex },
    transferValueAtomic: transferValueAtomic === null ? null : transferValueAtomic.toString(),
    seedHex: getRegtestSeedHex(),
    usedViewKeyIndexes,
    extraOutputs: [changeOutput],
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
    verificationKey: (statusView.proofKeys as { transfer?: unknown } | undefined)?.transfer,
  });
  const draft = await walletBrowser.buildTransfer({
    proofResult,
    outputs: proofResult.outputs,
    fundingUtxos: [withoutAddress(funding)],
    carrierFundingUtxo: withoutAddress(carrier),
    carrierSigningPubKeyHex: context.carrierSigningPubKeyHex,
    feeRateSatVb: context.feeRateSatVb,
    statusView,
    feeMode: 'self',
  });
  const signing = walletSigning(draft);
  pendingTransfers.set(signing.draftId, {
    spentNotes: inputs,
    outputNotes: proofResult.outputNotes as OutputNote[],
    changeViewKeyIndex: proofResult.changeViewKeyIndex,
  });
  return { ...signing, changeViewKeyIndex: proofResult.changeViewKeyIndex as number };
}

export async function finalizeRegtestTransfer(draftId: string, signedPsbts: string[]) {
  const pending = pendingTransfers.get(draftId);
  if (!pending) throw new Error('unknown TRANSFER draft');
  const result = await finalizeAndBroadcast(signedPsbts);
  const { broadcast } = result;
  if (!pending.outputNotes.every((note) => broadcast.block.leaves.includes(note.commitment))) {
    throw new Error('TRANSFER replay did not add every output note commitment');
  }
  pendingTransfers.delete(draftId);
  const txid = broadcast.txids.at(-1) as string;
  // Outputs owned by a spent note's key (change, or the merged note) stay in this wallet with that spend secret.
  const spendSecrets = new Map(pending.spentNotes.map((note) => [note.ownerPk, note.spendSecret]));
  const keptNotes = pending.outputNotes
    .filter((note) => spendSecrets.has(note.ownerPk) && BigInt(note.valueAtomic) > 0n)
    .map((note) => ({ ...note, spendSecret: spendSecrets.get(note.ownerPk) as string, txid }));
  regtestWallet.notes = regtestWallet.notes
    .filter((note) => !pending.spentNotes.includes(note))
    .concat(keptNotes);
  return {
    ...(republishRegtestStatus() ?? result),
    transfer: {
      txid,
      height: broadcast.height,
      acceptedByReplay: true,
      stateRoot: broadcast.stateRoot,
      changeViewKeyIndex: pending.changeViewKeyIndex,
    },
  };
}
