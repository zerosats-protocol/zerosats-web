import { decodeZsatAddress, nextViewKeyIndex } from 'zerosats-validator/consensus/browser';
import type { TransactionState } from '../api/types';
import { getAgreeingNodesForWallet, getNodeClient } from '../api/node-data-source';
import { agreedRawStatusView } from './tx-backend';
import { checkRelayNodePayout, type ValidNodePayoutScripts } from './relay-node-check';
import { forgetNodeWalletScan } from '../api/node-wallet-balance';
import { ACTIVE_NETWORK } from '../node/network';
import { getActiveDerivedWallet } from './key-derivation';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from './view-key-indexes';
import { nodeWriteBackend } from './node-tx-backend';
import { loadWalletBrowser, type WalletBrowser } from './wallet-browser-loader';
import { proofBytes } from './proof-sources';
import { inputVoucherCredits, maxSingleNoteCredits, requireTransferVouchers } from './transfer-voucher-balance';
import { requirePositiveTransferAmount } from './transfer-amount-validation';
import { buildRelayTransferDraft } from './relay-transfer-draft';
import { relayQuoteExpired, validateTransferRelayQuote } from './relay-quote-state';
import {
  CONFIRMATION_POLL_MS,
  CONFIRMATION_TIMEOUT_MS,
  codedError,
  resolveSelectedInputs,
} from './node-transaction-shared';
import {
  assertStepPlan,
  nextPlan,
  transferProofResult,
  transferStatusView,
} from './node-transfer';
import { isTxid } from '../api/relay-identifiers';
import { cancelUnusedRelayQuote } from '../api/relay-cancel-quote';
import { afterQuoteOrCancel, beforeSubmitOrCancel } from './relay-quote-lifecycle';
import {
  confirmHoldingNotes, markNotesPendingSpend, relaySubmitMayHaveBroadcast,
  spentCommitments,
} from './pending-note-spends';
import { readSpendableWalletNotes } from './spendable-wallet-notes';
import { afterSent, markSent } from './sent-transaction-error';

type DerivedWallet = NonNullable<ReturnType<typeof getActiveDerivedWallet>>;
type PrivateRelayQuote = Awaited<ReturnType<WalletBrowser['requestRelayQuote']>>;
// relayNodeChecked is false when the status view could not show deviant or outdated nodes (signet warns).
// expiresAt is this page's receive time plus the consensus quote TTL (M2): the node's clock is not trusted for it.
export type TransferRelayQuote = {
  quote: PrivateRelayQuote;
  nodeUrl: string;
  relayNodeChecked: boolean;
  expiresAt: number;
  // The voucher count the notes were selected for, when the first selection held too few (absent: the default).
  creditsNeeded?: number;
};

export async function checkQuoteRelayNode(walletBrowser: WalletBrowser, quote: PrivateRelayQuote) {
  const { nodes } = await getAgreeingNodesForWallet();
  return checkRelayNodePayout({
    validNodePayoutScripts: walletBrowser.validNodePayoutScripts as unknown as ValidNodePayoutScripts,
    rawStatusView: await agreedRawStatusView(nodes.map((node) => node.client)),
    nodePayoutScriptHex: quote.nodePayoutScriptHex,
    network: ACTIVE_NETWORK,
  });
}

// The notes, keys and chain view one full-privacy TRANSFER uses. The quote request and the transfer itself call this
// with the same creditsNeeded, so they select the same notes (the quote binds their nullifiers). Seventeenth review
// L-3: the notes are proven unspent only for the confirmed transfer (quotedBy set), and only by the node that quoted
// it, which has their nullifiers already; a quote proves nothing yet.
async function planRelayedTransfer(
  derived: DerivedWallet,
  recipientAddress: string,
  amountAtomic: bigint,
  creditsNeeded?: number,
  quotedBy?: string,
) {
  const { cursor, notes: availableNotes } = await readSpendableWalletNotes(derived);
  const plan = await nextPlan(availableNotes, amountAtomic, creditsNeeded ?? maxSingleNoteCredits(availableNotes));
  assertStepPlan(plan.step, plan.stepsAfterThis);
  if (plan.step !== 'SPEND') {
    throw codedError('TRANSFER_MERGE_REQUIRED', 'merge notes before a full-private transfer');
  }
  const inputs = await resolveSelectedInputs(plan.inputs, availableNotes, derived, cursor.notes,
    quotedBy === undefined ? 'later' : { onNode: quotedBy });
  const walletBrowser = await loadWalletBrowser();
  const noteTree = cursor.noteTree === null ? null : walletBrowser.createWalletNoteTree(cursor.noteTree);
  if (!noteTree) throw codedError('TRANSFER_NOTES_CHANGED', 'the local note tree is unavailable');
  const { backend } = await nodeWriteBackend('TRANSFER');
  const statusView = transferStatusView(await backend.statusView());
  const usedViewKeyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: derived.ownerPk });
  const recipient = decodeZsatAddress(recipientAddress, ACTIVE_NETWORK);
  return { inputs, walletBrowser, noteTree, backend, statusView, usedViewKeyIndexes, recipient };
}

type RelayedTransferPlan = Awaited<ReturnType<typeof planRelayedTransfer>>;

function proofArguments(plan: RelayedTransferPlan, derived: DerivedWallet, amountAtomic: bigint) {
  return {
    inputs: plan.inputs,
    noteTree: plan.noteTree,
    recipient: { ownerPk: plan.recipient.ownerPk, viewPkHex: plan.recipient.viewPkHex },
    transferValueAtomic: amountAtomic,
    seedHex: derived.seed,
    usedViewKeyIndexes: plan.usedViewKeyIndexes,
    verificationKey: plan.statusView.proofKeys?.transfer,
  };
}

function requiredVoucherCount(quote: PrivateRelayQuote): bigint {
  const requiredVouchers = BigInt(quote.requiredVouchers);
  if (requiredVouchers > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw codedError('RELAY_QUOTE_INVALID', 'the node quoted too many vouchers');
  }
  return requiredVouchers;
}

async function requestQuoteFor(plan: RelayedTransferPlan, derived: DerivedWallet, amountAtomic: bigint) {
  const preliminary = transferProofResult(await plan.walletBrowser.createTransferProofInBrowser({
    ...proofArguments(plan, derived, amountAtomic),
    changeViewKeyIndex: nextViewKeyIndex(plan.usedViewKeyIndexes),
    creditsSpent: 0,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
  }));
  if (!Array.isArray(preliminary.nullifiers) || preliminary.nullifiers.length < 1) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'the preliminary proof has no nullifiers');
  }
  const nodeUrl = (await getNodeClient()).url;
  const quote = await plan.walletBrowser.requestRelayQuote({
    nodeUrl,
    operation: 'TRANSFER',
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

export async function prepareNodeFullTransferQuote(
  recipientAddress: string,
  amountAtomic: bigint,
): Promise<TransferRelayQuote> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  requirePositiveTransferAmount(amountAtomic);
  // The quoted voucher count is known only after the quote. When the first selection holds too few vouchers, the
  // notes are selected again for that count and quoted once more.
  let creditsNeeded: number | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const plan = await planRelayedTransfer(derived, recipientAddress, amountAtomic, creditsNeeded);
    const { quote, nodeUrl, receivedAt } = await requestQuoteFor(plan, derived, amountAtomic);
    const result = await afterQuoteOrCancel(quote.quoteId, nodeUrl, async () => {
      const requiredVouchers = requiredVoucherCount(quote);
      if (inputVoucherCredits(plan.inputs) < requiredVouchers) return { requiredVouchers };
      const relayNode = await checkQuoteRelayNode(plan.walletBrowser, quote);
      return { requiredVouchers, relayNode };
    });
    if (result.relayNode) {
      return { quote, nodeUrl, relayNodeChecked: result.relayNode.checked,
        expiresAt: receivedAt + Number(plan.walletBrowser.RELAY_QUOTE_TTL_MILLISECONDS),
        ...(creditsNeeded === undefined ? {} : { creditsNeeded }),
      };
    }
    await cancelUnusedRelayQuote({ nodeUrl, network: ACTIVE_NETWORK, quoteId: quote.quoteId });
    creditsNeeded = Number(result.requiredVouchers);
  }
  throw codedError('TRANSFER_VOUCHERS_INSUFFICIENT', 'no note selection carries the quoted vouchers');
}

// The checks and note plan before proving a confirmed full-privacy TRANSFER. Nothing has been sent to the node yet.
async function prepareRelayedTransfer(
  derived: DerivedWallet,
  recipientAddress: string,
  amountAtomic: bigint,
  relay: TransferRelayQuote,
) {
  if (relayQuoteExpired(relay.expiresAt, Date.now())) throw codedError('QUOTE_EXPIRED', 'the node quote expired');
  const plan = await planRelayedTransfer(derived, recipientAddress, amountAtomic, relay.creditsNeeded, relay.nodeUrl);
  const requiredVouchers = requiredVoucherCount(relay.quote);
  requireTransferVouchers(inputVoucherCredits(plan.inputs), requiredVouchers);
  // Checked again before proving: the node set or its stakes may have changed since the quote.
  await checkQuoteRelayNode(plan.walletBrowser, relay.quote);
  const changeViewKeyIndex = nextViewKeyIndex(plan.usedViewKeyIndexes);
  // L1: reserve the change note's view key index right before proving. A submission that fails, or is finished later
  // by retry-reveal, still used it, and the next transfer must not reuse it.
  await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, changeViewKeyIndex);
  return { plan, requiredVouchers, changeViewKeyIndex };
}

type PreparedRelayedTransfer = Awaited<ReturnType<typeof prepareRelayedTransfer>>;

// The proof and relay draft of a confirmed full-privacy TRANSFER. Nothing has been sent to the node yet.
async function proveRelayedTransfer(
  prepared: PreparedRelayedTransfer,
  derived: DerivedWallet,
  amountAtomic: bigint,
  relay: TransferRelayQuote,
) {
  const { plan, requiredVouchers, changeViewKeyIndex } = prepared;
  const { quote } = relay;
  const proofResult = transferProofResult(await plan.walletBrowser.createTransferProofInBrowser({
    ...proofArguments(plan, derived, amountAtomic),
    changeViewKeyIndex,
    creditsSpent: Number(requiredVouchers),
    extraOutputs: quote.reveal.outputs.slice(1).map((output) => ({
      scriptHex: output.scriptHex,
      sats: output.amountSats,
    })),
    relayNodePayoutScriptHex: quote.nodePayoutScriptHex,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
  }));
  if (relayQuoteExpired(relay.expiresAt, Date.now())) {
    throw codedError('QUOTE_EXPIRED', 'the node quote expired during proving');
  }
  const quoteNullifiers = (quote as PrivateRelayQuote & { nullifiers?: string[] }).nullifiers;
  if (!Array.isArray(quoteNullifiers) || JSON.stringify(proofResult.nullifiers) !== JSON.stringify(quoteNullifiers)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'transfer nullifiers changed after the quote');
  }
  // The node funds and signs every BTC input of a relayed TRANSFER, so the draft carries no wallet inputs. The
  // validator's type still lists the wallet funding fields as required; buildTransfer rejects them with a relayQuote.
  const builderArgs = {
    proofResult,
    outputs: proofResult.outputs,
    statusView: plan.statusView,
    relayQuote: quote,
    nowMs: Date.now(),
  } as unknown as Parameters<WalletBrowser['buildTransfer']>[0] & { relayQuote: PrivateRelayQuote };
  return buildRelayTransferDraft(plan.walletBrowser, builderArgs);
}

export async function *nodeRelayedTransfer(
  derived: DerivedWallet,
  recipientAddress: string,
  amountAtomic: bigint,
  relay: TransferRelayQuote,
): AsyncGenerator<TransactionState> {
  const { quote, nodeUrl } = relay;
  // Until submitRelayedTransaction the node has not received this transfer: a failure cancels the quote.
  const prepared = await beforeSubmitOrCancel(quote.quoteId, nodeUrl,
    () => prepareRelayedTransfer(derived, recipientAddress, amountAtomic, relay));
  const { walletBrowser, backend } = prepared.plan;
  yield { status: 'proving' };
  const relayDraft = await beforeSubmitOrCancel(quote.quoteId, nodeUrl,
    () => proveRelayedTransfer(prepared, derived, amountAtomic, relay));
  const spentNotes = spentCommitments(prepared.plan.inputs);
  let submitted: Record<string, unknown>;
  try {
    submitted = await walletBrowser.submitRelayedTransaction({ nodeUrl, draft: relayDraft });
  } catch (error) {
    if ((error as { code?: string }).code === 'QUOTE_EXPIRED') throw error;
    // The node may already have broadcast the commit, and retry-reveal can still finish this transfer.
    const maybeSent = relaySubmitMayHaveBroadcast(error);
    if (maybeSent) markNotesPendingSpend(spentNotes);
    throw Object.assign(maybeSent ? markSent(error, 'maybe')
      : error instanceof Error ? error : new Error('relay submission failed'), {
      code: (error as { code?: string }).code ?? 'RELAY_SUBMIT_FAILED',
      relayRetry: { nodeUrl, quoteId: quote.quoteId },
    });
  }
  markNotesPendingSpend(spentNotes);
  const commitTxid = submitted.commitTxid;
  const revealTxid = submitted.revealTxid;
  if (!isTxid(commitTxid) || !isTxid(revealTxid)) {
    throw codedError('RELAY_RESPONSE_INVALID', 'the relay returned invalid transaction ids');
  }
  yield { status: 'signed', txid: commitTxid };
  yield { status: 'mempool', txid: revealTxid };
  const height = await confirmHoldingNotes(spentNotes, () => afterSent(revealTxid,
    () => backend.awaitConfirmation(revealTxid, {
      timeoutMs: CONFIRMATION_TIMEOUT_MS,
      pollMs: CONFIRMATION_POLL_MS,
    })));
  forgetNodeWalletScan();
  yield { status: 'confirmed', txid: revealTxid, height };
}

