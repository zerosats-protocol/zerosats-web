import { decodeZsatAddress, nextViewKeyIndex } from 'zerosats-validator/consensus/browser';
import type { TransactionOperationStep, TransactionState, TransactionSummary } from '../api/types';
import { getNodeClient } from '../api/node-data-source';
import { forgetNodeWalletScan } from '../api/node-wallet-balance';
import { ACTIVE_NETWORK } from '../node/network';
import { getActiveDerivedWallet } from './key-derivation';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from './view-key-indexes';
import { nodeTxBackend, nodeWriteBackend } from './node-tx-backend';
import { getRequiredVouchers } from './privacy-payment-mode';
import { loadWalletBrowser, type WalletBrowser } from './wallet-browser-loader';
import { proofBytes } from './proof-sources';
import { selectVoucherNotes } from './node-voucher-selection';
import { inputVoucherCredits } from './transfer-voucher-balance';
import { checkQuoteRelayNode, type TransferRelayQuote } from './node-transfer-relay';
import { relayQuoteExpired, validateTransferRelayQuote } from './relay-quote-state';
import { buildRelayTransferDraft } from './relay-transfer-draft';
import { buildAndSignTransferStep, transferProofResult, transferStatusView } from './node-transfer';
import { isTxid } from '../api/relay-identifiers';
import { cancelUnusedRelayQuote } from '../api/relay-cancel-quote';
import { afterQuoteOrCancel, beforeSubmitOrCancel } from './relay-quote-lifecycle';
import {
  CONFIRMATION_POLL_MS, CONFIRMATION_TIMEOUT_MS, codedError, resolveSelectedInputs, sendAndFollow,
} from './node-transaction-shared';
import {
  confirmHoldingNotes, followNoteSpend, markNotesPendingSpend, relaySubmitMayHaveBroadcast,
  spentCommitments,
} from './pending-note-spends';
import { readSpendableWalletNotes } from './spendable-wallet-notes';
import { afterSent, markSent } from './sent-transaction-error';

type DerivedWallet = NonNullable<ReturnType<typeof getActiveDerivedWallet>>;
type RelayQuote = Awaited<ReturnType<WalletBrowser['requestRelayQuote']>>;

function transferCount(count: bigint): number {
  if (count <= 0n || count > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw codedError('TRANSFER_AMOUNT_INVALID', 'voucher count must be positive and within the browser limit');
  }
  return Number(count);
}

// quotedBy: the node that quoted the confirmed transfer, the only one asked to prove its notes unspent; a quote proves
// nothing yet (seventeenth review L-3, as node-transfer-relay.ts).
async function voucherPlan(derived: DerivedWallet, creditsNeeded: bigint, quotedBy?: string) {
  const { cursor, notes: available } = await readSpendableWalletNotes(derived);
  const plan = selectVoucherNotes(available, creditsNeeded);
  if (plan.step === 'MERGE') throw codedError('TRANSFER_MERGE_REQUIRED', 'merge voucher notes first');
  const inputs = await resolveSelectedInputs(plan.inputs, available, derived, cursor.notes,
    quotedBy === undefined ? 'later' : { onNode: quotedBy });
  const browser = await loadWalletBrowser();
  const noteTree = cursor.noteTree === null ? null : browser.createWalletNoteTree(cursor.noteTree);
  if (!noteTree) throw codedError('TRANSFER_NOTES_CHANGED', 'the local note tree is unavailable');
  const { backend } = await nodeWriteBackend('TRANSFER');
  const statusView = transferStatusView(await backend.statusView());
  const usedViewKeyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: derived.ownerPk });
  return { inputs, browser, noteTree, backend, statusView, usedViewKeyIndexes };
}

type VoucherPlan = Awaited<ReturnType<typeof voucherPlan>>;

function proofArguments(plan: VoucherPlan, derived: DerivedWallet, recipientAddress: string, count: number) {
  const recipient = decodeZsatAddress(recipientAddress, ACTIVE_NETWORK);
  return {
    inputs: plan.inputs,
    noteTree: plan.noteTree,
    recipient: { ownerPk: recipient.ownerPk, viewPkHex: recipient.viewPkHex },
    transferValueAtomic: 0n,
    recipientCredits: count,
    seedHex: derived.seed,
    usedViewKeyIndexes: plan.usedViewKeyIndexes,
    verificationKey: plan.statusView.proofKeys?.transfer,
  };
}

async function quoteFor(plan: VoucherPlan, derived: DerivedWallet, recipient: string, count: number) {
  const preliminary = transferProofResult(await plan.browser.createTransferProofInBrowser({
    ...proofArguments(plan, derived, recipient, count),
    changeViewKeyIndex: nextViewKeyIndex(plan.usedViewKeyIndexes),
    creditsSpent: 0,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
  }));
  if (!Array.isArray(preliminary.nullifiers) || preliminary.nullifiers.length < 1) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'the preliminary proof has no nullifiers');
  }
  const nodeUrl = (await getNodeClient()).url;
  const quote = await plan.browser.requestRelayQuote({
    nodeUrl, operation: 'TRANSFER',
    outputs: preliminary.outputs.map((output) => ({
      scriptHex: output.scriptHex,
      amountSats: String(output.amountSats ?? output.sats),
    })),
    nullifiers: preliminary.nullifiers,
  });
  const receivedAt = Date.now();
  await afterQuoteOrCancel(quote.quoteId, nodeUrl, async () => {
    validateTransferRelayQuote(quote, (await plan.backend.feeRate(undefined)).feeRateSatPerVb);
  });
  return { quote, nodeUrl, receivedAt };
}

// The vouchers the first selection must cover: the transfer plus the relay fee as the validator's formula gives it at
// the wallet's fee rate. Selecting for the transfer alone would pick a note that cannot pay the fee, send its
// nullifier to the node with the quote request, and then send a second note's nullifier with the retry, which lets
// the node link two of the wallet's notes. With the fee included the first quote normally stands.
async function firstQuoteCredits(count: bigint): Promise<bigint> {
  const feeRate = (await (await nodeTxBackend()).feeRate(undefined)).feeRateSatPerVb;
  return count + (getRequiredVouchers('TRANSFER', feeRate) ?? 0n);
}

// Selects notes for creditsNeeded. When the wallet holds less than that (the estimate can exceed the node's actual
// fee), it selects for the transfer alone and lets the quote say what is needed.
async function planCoveringCredits(
  derived: DerivedWallet, count: bigint, creditsNeeded: bigint, mayFallBackToCount: boolean,
) {
  try {
    return { ...await voucherPlan(derived, creditsNeeded), creditsCovered: creditsNeeded };
  } catch (error) {
    const insufficient = (error as { code?: unknown }).code === 'TRANSFER_VOUCHERS_INSUFFICIENT';
    if (!insufficient || !mayFallBackToCount || creditsNeeded === count) throw error;
    return { ...await voucherPlan(derived, count), creditsCovered: count };
  }
}

export async function prepareNodeVoucherTransferQuote(
  recipient: string,
  count: bigint,
): Promise<TransferRelayQuote> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const recipientCount = transferCount(count);
  let creditsNeeded = await firstQuoteCredits(count);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const plan = await planCoveringCredits(derived, count, creditsNeeded, attempt === 0);
    creditsNeeded = plan.creditsCovered;
    const { quote, nodeUrl, receivedAt } = await quoteFor(plan, derived, recipient, recipientCount);
    const result = await afterQuoteOrCancel(quote.quoteId, nodeUrl, async () => {
      const debit = BigInt(quote.requiredVouchers);
      if (debit > BigInt(Number.MAX_SAFE_INTEGER)) throw codedError('RELAY_QUOTE_INVALID', 'quote count too large');
      if (inputVoucherCredits(plan.inputs) < count + debit) return { debit };
      const relayNode = await checkQuoteRelayNode(plan.browser, quote);
      return { debit, relayNode };
    });
    if (result.relayNode) {
      return { quote, nodeUrl, relayNodeChecked: result.relayNode.checked,
        expiresAt: receivedAt + Number(plan.browser.RELAY_QUOTE_TTL_MILLISECONDS),
        creditsNeeded: transferCount(creditsNeeded),
      };
    }
    await cancelUnusedRelayQuote({ nodeUrl, network: ACTIVE_NETWORK, quoteId: quote.quoteId });
    creditsNeeded = count + result.debit;
    transferCount(creditsNeeded);
  }
  throw codedError('TRANSFER_VOUCHERS_INSUFFICIENT', 'no note selection carries transfer and fee vouchers');
}

async function *semiVoucherTransfer(
  derived: DerivedWallet, recipientAddress: string, count: bigint, confirmedFeeRate: number | undefined,
): AsyncGenerator<TransactionState> {
  let stepNumber = 0;
  let totalSteps = 1;
  while (true) {
    const { cursor, notes: available } = await readSpendableWalletNotes(derived);
    const plan = selectVoucherNotes(available, count);
    stepNumber += 1;
    totalSteps = Math.max(totalSteps, stepNumber + plan.stepsAfterThis);
    const inputs = await resolveSelectedInputs(plan.inputs, available, derived, cursor.notes);
    const isMerge = plan.step === 'MERGE';
    const built = await buildAndSignTransferStep({
      inputs, cursor, derived, confirmedFeeRate,
      recipientAddress: isMerge ? null : recipientAddress,
      transferAmountAtomic: isMerge ? null : 0n,
      ...(isMerge ? {} : { recipientCredits: transferCount(count) }),
    });
    const operationStep: TransactionOperationStep = {
      kind: isMerge ? 'merge' : 'spend', number: stepNumber, total: totalSteps,
    };
    const recordChangeIndex = async () => {
      await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, built.changeViewKeyIndex);
    };
    yield* followNoteSpend(spentCommitments(inputs), (onPossiblyBroadcast) => sendAndFollow(
      built.backend, built.signedPsbts, recordChangeIndex, operationStep, undefined, onPossiblyBroadcast));
    if (!isMerge) return;
  }
}

// The checks and note plan before proving a confirmed full-privacy voucher transfer. Nothing has been sent to the node.
async function prepareFullVoucherTransfer(derived: DerivedWallet, count: bigint, relay: TransferRelayQuote) {
  if (relayQuoteExpired(relay.expiresAt, Date.now())) throw codedError('QUOTE_EXPIRED', 'relay quote expired');
  const debit = BigInt(relay.quote.requiredVouchers);
  const needed = BigInt(relay.creditsNeeded ?? transferCount(count + debit));
  const plan = await voucherPlan(derived, needed, relay.nodeUrl);
  if (inputVoucherCredits(plan.inputs) < count + debit) {
    throw codedError('TRANSFER_VOUCHERS_INSUFFICIENT', 'selected notes lack transfer and fee vouchers');
  }
  await checkQuoteRelayNode(plan.browser, relay.quote);
  const changeViewKeyIndex = nextViewKeyIndex(plan.usedViewKeyIndexes);
  await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, changeViewKeyIndex);
  return { plan, debit, changeViewKeyIndex };
}

type PreparedVoucherTransfer = Awaited<ReturnType<typeof prepareFullVoucherTransfer>>;

// The proof and relay draft of a confirmed full-privacy voucher transfer. Nothing has been sent to the node yet.
async function proveFullVoucherTransfer(
  prepared: PreparedVoucherTransfer,
  derived: DerivedWallet, recipient: string, count: bigint, relay: TransferRelayQuote,
) {
  const { plan, debit, changeViewKeyIndex } = prepared;
  const proofResult = transferProofResult(await plan.browser.createTransferProofInBrowser({
    ...proofArguments(plan, derived, recipient, transferCount(count)),
    changeViewKeyIndex,
    creditsSpent: transferCount(debit),
    extraOutputs: relay.quote.reveal.outputs.slice(1).map((output) => ({
      scriptHex: output.scriptHex, sats: output.amountSats,
    })),
    relayNodePayoutScriptHex: relay.quote.nodePayoutScriptHex,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
  }));
  if (relayQuoteExpired(relay.expiresAt, Date.now())) throw codedError('QUOTE_EXPIRED', 'relay quote expired');
  const quotedNullifiers = (relay.quote as RelayQuote & { nullifiers?: string[] }).nullifiers;
  if (!Array.isArray(quotedNullifiers)
    || JSON.stringify(proofResult.nullifiers) !== JSON.stringify(quotedNullifiers)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'transfer nullifiers changed after the quote');
  }
  const builderArgs = {
    proofResult, outputs: proofResult.outputs, statusView: plan.statusView,
    recipientCredits: transferCount(count), relayQuote: relay.quote, nowMs: Date.now(),
  } as unknown as Parameters<WalletBrowser['buildTransfer']>[0] & { relayQuote: RelayQuote };
  return buildRelayTransferDraft(plan.browser, builderArgs);
}

async function *fullVoucherTransfer(
  derived: DerivedWallet, recipient: string, count: bigint, relay: TransferRelayQuote,
): AsyncGenerator<TransactionState> {
  const { quoteId } = relay.quote;
  // Until submitRelayedTransaction the node has not received this transfer: a failure cancels the quote.
  const prepared = await beforeSubmitOrCancel(quoteId, relay.nodeUrl,
    () => prepareFullVoucherTransfer(derived, count, relay));
  const { plan } = prepared;
  yield { status: 'proving' };
  const relayDraft = await beforeSubmitOrCancel(quoteId, relay.nodeUrl,
    () => proveFullVoucherTransfer(prepared, derived, recipient, count, relay));
  const spentNotes = spentCommitments(plan.inputs);
  let submitted: Record<string, unknown>;
  try {
    submitted = await plan.browser.submitRelayedTransaction({ nodeUrl: relay.nodeUrl, draft: relayDraft });
  } catch (error) {
    if ((error as { code?: string }).code === 'QUOTE_EXPIRED') throw error;
    // The node may already have broadcast the commit, and retry-reveal can still finish this transfer.
    const maybeSent = relaySubmitMayHaveBroadcast(error);
    if (maybeSent) markNotesPendingSpend(spentNotes);
    throw Object.assign(maybeSent ? markSent(error, 'maybe')
      : error instanceof Error ? error : new Error('relay submission failed'), {
      code: (error as { code?: string }).code ?? 'RELAY_SUBMIT_FAILED',
      relayRetry: { nodeUrl: relay.nodeUrl, quoteId: relay.quote.quoteId },
    });
  }
  markNotesPendingSpend(spentNotes);
  if (!isTxid(submitted.commitTxid) || !isTxid(submitted.revealTxid)) {
    throw codedError('RELAY_RESPONSE_INVALID', 'relay returned invalid transaction ids');
  }
  yield { status: 'signed', txid: submitted.commitTxid };
  yield { status: 'mempool', txid: submitted.revealTxid };
  const revealTxid = submitted.revealTxid;
  const height = await confirmHoldingNotes(spentNotes, () => afterSent(revealTxid,
    () => plan.backend.awaitConfirmation(revealTxid, {
      timeoutMs: CONFIRMATION_TIMEOUT_MS, pollMs: CONFIRMATION_POLL_MS,
    })));
  forgetNodeWalletScan();
  yield { status: 'confirmed', txid: submitted.revealTxid, height };
}

export async function *nodeVoucherTransfer(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  const recipient = summary.voucherTransferRecipient;
  const count = summary.voucherTransferCount;
  const mode = summary.voucherTransferPrivacyMode;
  if (!recipient || count === undefined || !mode) {
    throw codedError('TRANSFER_AMOUNT_INVALID', 'voucher transfer request is incomplete');
  }
  transferCount(count);
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  if (mode === 'semi') {
    yield { status: 'proving' };
    yield* semiVoucherTransfer(derived, recipient, count, summary.confirmedFeeRateSatPerVb);
    return;
  }
  if (mode !== 'full' || !summary.transferRelayQuote || !summary.transferRelayNodeUrl) {
    throw codedError('RELAY_QUOTE_REQUIRED', 'a full-private voucher transfer needs a node quote');
  }
  yield* fullVoucherTransfer(derived, recipient, count, {
    quote: summary.transferRelayQuote,
    nodeUrl: summary.transferRelayNodeUrl,
    relayNodeChecked: summary.transferRelayNodeChecked ?? false,
    expiresAt: summary.transferRelayExpiresAt ?? 0,
    creditsNeeded: summary.voucherTransferRelayCreditsNeeded,
  });
}
