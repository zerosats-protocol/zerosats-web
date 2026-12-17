// Nodes-mode transactions: built in the browser with the validator's builders, funded and signed by the connected
// extension, sent through the agreeing nodes (TxBackend), and followed until a node's chain confirms them.
import type { TransactionState, TransactionSummary } from '../api/types';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { refuseSpendWithoutRecentSecondNode } from './second-node-rule';
import { MAX_CLAIM_OWNERS } from 'zerosats-validator/consensus/params';
import { proveClaimOwners } from './claim-owner-proofs';
import { failedState } from './failed-state';
import { getActiveDerivedWallet } from './key-derivation';
import { nodeWriteBackend } from './node-tx-backend';
import { pendingEntitlementsOf } from './scan-cursor';
import { loadDeriveBuyerOneTimeKeyFromSeed, loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';
import { builderUtxo } from './wallet-utxos';
import { requireConfirmedClaimAmount } from './claim-confirmed-terms';
import { nodeTransfer } from './node-transfer';
import { nodeVoucherTransfer } from './node-voucher-transfer';
import { nodeVoucherBuy } from './node-voucher-buy';
import { runNodeMarketTransaction } from './node-market-transactions';
import { nodeMint } from './node-mint';
import { nodeStake } from './node-stake';
import { nodeUnstake } from './node-unstake';
import { codedError, fundingOutputError, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { claimOwnerSpendKey } from './claim-owner-selection';
import { deriveMintSpendKeys } from './mint-spend-keys';
import { getNodeWallet } from './node-wallet';
import { runWithWalletLiveness } from './wallet-liveness';
import { nodeReferrerRegistration, nodeReferrerRegistrations } from './node-referrer-registration';

// The builders take outputs without the wallet's address.
function connectedWallet() {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  return derived;
}

// CLAIM of one batch of this wallet's pending entitlements (claim-batches.ts): each owner proves its key — a MINT's
// buyer key from its key index, the wallet identity for a referral reward — and the note goes to a fresh buyer key.
async function *nodeClaim(summary: TransactionSummary, recordIds: readonly string[]): AsyncGenerator<TransactionState> {
  const derived = connectedWallet();
  const { backend } = await nodeWriteBackend('CLAIM');
  const [statusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(),
    backend.feeRate(summary.confirmedFeeRateSatPerVb),
    backend.fundingUtxos(),
    readNodeWalletCursor(),
  ]);
  const wanted = new Set(recordIds);
  const entries = pendingEntitlementsOf(cursor).filter((entry) => wanted.has(String(entry.entitlementIds[0])));
  if (wanted.size === 0 || entries.length !== wanted.size) {
    throw codedError('CLAIM_RECORDS_CHANGED', 'the selected records are no longer pending');
  }
  const deriveMintKey = await loadDeriveMintOneTimeKeyFromSeed();
  const mintSpendKeys = await deriveMintSpendKeys(derived.seed, cursor.nextMintKeyIndex);
  const owners = new Map<string, string>();
  for (const entry of entries) {
    if (entry.mintKeyIndex !== undefined) {
      const key = await deriveMintKey({ seedHex: derived.seed, keyIndex: entry.mintKeyIndex as number });
      owners.set(String(key.buyerPk), key.buyerSpendSecret);
    } else {
      const ownerKey = claimOwnerSpendKey(String(entry.ownerPk), {
        ownerPk: derived.ownerPk,
        spendSecret: derived.spendSecret,
      }, mintSpendKeys);
      owners.set(ownerKey.ownerPk, ownerKey.spendSecret);
    }
  }
  if (owners.size > MAX_CLAIM_OWNERS) {
    throw codedError('CLAIM_TOO_MANY_OWNERS', 'one CLAIM proves at most MAX_CLAIM_OWNERS owners');
  }
  if (utxos.length < 1) {
    throw fundingOutputError('FUNDING_OUTPUTS_EMPTY', 'CLAIM needs a wallet output for its carrier', utxos);
  }
  const walletBrowser = await loadWalletBrowser();
  const recipientIndex = walletBrowser.createRandomBuyerKeyIndex();
  const deriveBuyerKey = await loadDeriveBuyerOneTimeKeyFromSeed();
  const recipient = await deriveBuyerKey({ seedHex: derived.seed, keyIndex: recipientIndex });
  // A CLAIM is funded by its carrier output alone: the smallest that covers it.
  const { carrier } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings);
  const args = {
    recordIds: [...wanted],
    recipient: { ownerPk: recipient.buyerPk, buyerKeyIndex: recipientIndex },
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
  };
  const prepared = await walletBrowser.prepareClaim(args);
  requireConfirmedClaimAmount(summary, prepared.valueAtomic);
  const proofResults = await proveClaimOwners(
    [...owners].map(([ownerId, spendSecret]) => ({ ownerId, spendSecret })),
    String(prepared.claimPayloadHash),
    (statusView.proofKeys as { claimOwner?: unknown } | undefined)?.claimOwner,
  );
  const draft = await walletBrowser.buildClaim({ ...args, proofResults });
  yield* sendAndFollow(backend, await backend.sign(draft.psbts, draft.signingPlan));
}

// The kinds a build with two or more nodes holds back on one node's word (second-node-rule.ts): they spend notes, MINT,
// or pay bitcoin for a lot. CLAIM, CANCEL, UNSTAKE and a referrer registration are not held back.
const SECOND_NODE_KINDS: ReadonlySet<TransactionSummary['kind']> = new Set(['mint', 'transfer', 'voucher-transfer',
  'voucher-buy', 'list', 'buy', 'stake']);

async function *dispatchNodeTransaction(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  if (SECOND_NODE_KINDS.has(summary.kind)) refuseSpendWithoutRecentSecondNode();
  if (summary.kind === 'mint' && summary.mintShares !== undefined) {
    yield* nodeMint(connectedWallet(), summary, summary.mintShares);
    return;
  }
  if (summary.kind === 'claim' && summary.claimRecordIds !== undefined) {
    yield { status: 'proving' };
    yield* nodeClaim(summary, summary.claimRecordIds);
    return;
  }
  if (summary.kind === 'referrer-registration' && summary.referrerPayoutAddress
    && summary.referrerRegistrationOwnerPk) {
    yield { status: 'proving' };
    const { referrerRegistrationOwnerPks: batch, referrerPayoutAddress: payout, confirmedFeeRateSatPerVb } = summary;
    yield* batch ? nodeReferrerRegistrations(payout, batch, confirmedFeeRateSatPerVb)
      : nodeReferrerRegistration(payout, summary.referrerRegistrationOwnerPk, confirmedFeeRateSatPerVb);
    return;
  }
  if (summary.kind === 'transfer' && summary.transferRecipient !== undefined
    && summary.transferAmountAtomic !== undefined && summary.transferPrivacyMode !== undefined) {
    if (summary.transferPrivacyMode === 'semi') yield { status: 'proving' };
    yield* nodeTransfer(summary.transferRecipient, summary.transferAmountAtomic, summary.transferPrivacyMode,
      summary.confirmedFeeRateSatPerVb, summary.transferRelayQuote && summary.transferRelayNodeUrl
        ? { quote: summary.transferRelayQuote, nodeUrl: summary.transferRelayNodeUrl,
          relayNodeChecked: summary.transferRelayNodeChecked ?? false,
          expiresAt: summary.transferRelayExpiresAt ?? 0,
          creditsNeeded: summary.transferRelayCreditsNeeded }
        : undefined);
    return;
  }
  if (summary.kind === 'voucher-buy' && summary.voucherBuyCount !== undefined) {
    yield* nodeVoucherBuy(summary.voucherBuyCount, summary.outputs[0]?.amount, summary.confirmedFeeRateSatPerVb);
    return;
  }
  const { voucherTransferRecipient: to, voucherTransferCount: count, voucherTransferPrivacyMode: mode } = summary;
  if (summary.kind === 'voucher-transfer' && to !== undefined && count !== undefined && mode !== undefined) {
    yield* nodeVoucherTransfer(summary);
    return;
  }
  if (summary.kind === 'list' || summary.kind === 'buy' || summary.kind === 'cancel') {
    if (summary.kind === 'list' && summary.marketPrivacyMode === 'semi') yield { status: 'proving' };
    yield* runNodeMarketTransaction(summary);
    return;
  }
  const { unstakeStakeTxid, unstakeSignature, outputs, confirmedFeeRateSatPerVb } = summary;
  if (summary.kind === 'stake') {
    yield { status: 'proving' };
    const { stakePayoutAddress: payout, stakeNodePublicKey: nodeKey } = summary;
    yield* nodeStake(payout, nodeKey, outputs[0]?.amount, confirmedFeeRateSatPerVb);
    return;
  }
  if (summary.kind === 'unstake' && unstakeStakeTxid !== undefined && unstakeSignature !== undefined) {
    yield* nodeUnstake(unstakeStakeTxid, unstakeSignature, outputs[0]?.amount, confirmedFeeRateSatPerVb);
    return;
  }
  yield { status: 'failed', reason: { code: 'READ_ONLY', messageKey: 'errors.nodeReadOnly' } };
}

export async function *runNodeTransaction(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  let afterMerge = false;
  let cancelled: { txids: string[]; total: number } | undefined;
  // The one place that marks a failure after earlier transactions of the same operation confirmed, whatever its code
  // (shown by TransactionStatus).
  const marked = (state: TransactionState): TransactionState => (state.status !== 'failed' ? state
    : { ...state, ...(afterMerge ? { afterMerge } : {}), ...(cancelled ? { cancelled } : {}) });
  try {
    const wallet = getNodeWallet();
    const run = () => dispatchNodeTransaction(summary);
    for await (const state of wallet ? runWithWalletLiveness(wallet.adapter, wallet.account.address, run) : run()) {
      const step = state.status === 'confirmed' ? state.operationStep : undefined;
      if (step?.kind === 'merge') afterMerge = true;
      if (state.status === 'confirmed' && step?.kind === 'cancel') {
        cancelled = { txids: [...(cancelled?.txids ?? []), state.txid], total: step.total };
      }
      yield marked(state);
    }
  } catch (error) {
    yield marked(failedState(error));
  }
}
