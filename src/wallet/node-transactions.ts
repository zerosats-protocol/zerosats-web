// Nodes-mode transactions: built in the browser with the validator's builders, funded and signed by the connected
// extension, sent through the agreeing nodes (TxBackend), and followed until a node's chain confirms them.
import type { MintReferralOutcome, TransactionState, TransactionSummary } from '../api/types';
import { readNodeWalletCursor, readNodeWalletSpendState } from '../api/node-wallet-balance';
import { refuseSpendWithoutRecentSecondNode, requireSecondNode, secondNodeRequired } from './second-node-rule';
import { MAX_CLAIM_OWNERS } from 'zerosats-validator/consensus/params';
import { proveClaimOwners } from './claim-owner-proofs';
import { getWalletErrorMessageKey, getWalletErrorMessageValues } from './error-message-key';
import { getActiveDerivedWallet } from './key-derivation';
import { nodeWriteBackend } from './node-tx-backend';
import { pendingEntitlementsOf } from './scan-cursor';
import { loadDeriveBuyerOneTimeKeyFromSeed, loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';
import { builderUtxo, type FundingUtxo } from './wallet-utxos';
import { mintEnded, mintStartState } from '../mint/mint-start';
import { mintParameters, mintStartHeight } from '../node/network-params';
import { requireConfirmedMintTerms } from './mint-confirmed-terms';
import { checkUnsignedMint } from './mint-key-index';
import { requireConfirmedClaimAmount } from './claim-confirmed-terms';
import { nodeTransfer } from './node-transfer';
import { nodeVoucherTransfer } from './node-voucher-transfer';
import { nodeVoucherBuy } from './node-voucher-buy';
import { runNodeMarketTransaction } from './node-market-transactions';
import { nodeStake } from './node-stake';
import { nodeUnstake } from './node-unstake';
import { codedError, fundingOutputError, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { mintReferrerOption } from '../referral/referral-code';
import { ACTIVE_NETWORK } from '../node/network';
import { mintReferralInput, requireSeenMintReferral } from './mint-referral-btc';
import { claimOwnerSpendKey } from './claim-owner-selection';
import { deriveMintSpendKeys } from './mint-spend-keys';
import { getNodeWallet } from './node-wallet';
import { runWithWalletLiveness } from './wallet-liveness';
import { spendFailureCode } from './pending-note-spends';
import { nodeReferrerRegistration, nodeReferrerRegistrations } from './node-referrer-registration';

// A wallet that the user declined to sign with reports a numeric 4001 (EIP-1193 style: UniSat, OKX), or a message
// naming the rejection. Errors that carry one of our own string codes keep it.
export function walletRejectionCode(error: unknown): 'WALLET_REQUEST_REJECTED' | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === 4001 || code === '4001' || code === 'ACTION_REJECTED') return 'WALLET_REQUEST_REJECTED';
  if (typeof code === 'string' && code !== '') return undefined;
  return typeof message === 'string' && /\buser (?:rejected|denied|cancell?ed|declined)\b/i.test(message)
    ? 'WALLET_REQUEST_REJECTED' : undefined;
}

// Next-version item 4: what the failure page shows under its message: an error's own detail; and for a failure that
// falls back on the generic TRANSACTION_NOT_SENT copy, the error's message, so the page still says what went wrong.
// At most MAX_DETAIL_CHARS.
const MAX_DETAIL_CHARS = 300;
function failureDetail(error: unknown, generic: boolean): string | undefined {
  const { detail, message } = (typeof error === 'object' && error !== null ? error : {}) as
    { detail?: unknown; message?: unknown };
  const text = typeof detail === 'string' && detail !== '' ? detail
    : !generic ? '' : typeof message === 'string' ? message : typeof error === 'string' ? error : '';
  return text === '' ? undefined : text.length > MAX_DETAIL_CHARS ? `${text.slice(0, MAX_DETAIL_CHARS - 1)}…` : text;
}

export function failedState(error: unknown): TransactionState {
  const rawCode = walletRejectionCode(error) ?? (error as { code?: string }).code;
  const code = rawCode === undefined ? undefined : spendFailureCode(rawCode);
  // An error without a code has no copy of its own: the page shows the generic message, the console keeps the cause.
  if (code === undefined) console.error('Transaction not sent:', error);
  const generic = code === undefined || code === 'TRANSACTION_NOT_SENT' || getWalletErrorMessageKey(code) === undefined;
  const detail = failureDetail(error, generic);
  // The validator's builders report INSUFFICIENT_FUNDS with shortfallSats (a number); our own commit-change planning
  // reports it as a decimal string. Either way the message names what is missing.
  const shortfall = (error as { shortfallSats?: unknown }).shortfallSats;
  const shortfallSats = typeof shortfall === 'number' && Number.isSafeInteger(shortfall) && shortfall > 0
    ? String(shortfall) : typeof shortfall === 'string' && /^[1-9][0-9]{0,15}$/.test(shortfall) ? shortfall : undefined;
  const minimumSats = (error as { minimumSats?: unknown }).minimumSats;
  const state = failedReason(code ?? 'TRANSACTION_NOT_SENT', detail,
    shortfallSats, typeof minimumSats === 'string' && /^[1-9][0-9]{0,15}$/.test(minimumSats) ? minimumSats : undefined);
  const { relayRetry: retry, mintReferral } = error as { relayRetry?: { nodeUrl: string; quoteId: string };
    mintReferral?: MintReferralOutcome };
  if (state.status !== 'failed') return state;
  return { ...state, ...(retry ? { relayRetry: retry } : {}), ...(mintReferral ? { mintReferral } : {}) };
}

function failedReason(code: string, detail?: string, shortfallSats?: string, minimumSats?: string): TransactionState {
  // An insufficient balance names how much is missing when the builder inputs allow working it out.
  const messageKey = code === 'INSUFFICIENT_FUNDS' && shortfallSats !== undefined
    ? 'errors.insufficientFundsShort'
    : getWalletErrorMessageKey(code) ?? 'errors.transactionNotSent';
  return { status: 'failed', reason: {
    code,
    messageKey,
    ...(detail ? { detail } : {}),
    ...(shortfallSats !== undefined ? { values: { shortfallSats } } : {}),
    ...(minimumSats !== undefined ? { values: { minimumSats: Number(minimumSats).toLocaleString('en') } } : {}),
    ...(getWalletErrorMessageValues(code) ? { values: getWalletErrorMessageValues(code) } : {}),
  } };
}

// The builders take outputs without the wallet's address.
function connectedWallet() {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  return derived;
}

// MINT pays from the wallet's outputs and funds the payload carrier from a separate one.
async function *nodeMint(summary: TransactionSummary, shares: number): AsyncGenerator<TransactionState> {
  const derived = connectedWallet();
  const { backend, agreeingNodes } = await nodeWriteBackend('MINT');
  const [statusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(),
    backend.feeRate(),
    backend.fundingUtxos(),
    readNodeWalletSpendState().then((state) => state.cursor),
  ]);
  // The start height is a consensus value from this wallet's own parameters, not from a node.
  const nodeTipHeight = statusView.height;
  if (typeof nodeTipHeight !== 'number' || !Number.isSafeInteger(nodeTipHeight) || nodeTipHeight < 0) {
    throw codedError('MINT_NOT_STARTED', 'MINT requires a valid node status height');
  }
  if (mintStartState(mintStartHeight(), nodeTipHeight).status !== 'open') {
    throw codedError('MINT_NOT_STARTED', 'MINT has not started at the node status height');
  }
  // The agreed status view's mint, not one node's /mint/stage.
  const mint = (statusView.mint ?? {}) as { closeHeight?: number | null; mintedShares?: number };
  const soldShares = Number(mint.mintedShares ?? 0);
  if (mintEnded(nodeTipHeight, mint.closeHeight ?? null, soldShares, mintParameters().totalShares)) {
    throw codedError('MINT_ENDED', 'minting has ended at the node status height');
  }
  // Scan v2, item 6 (M19): the MINT key index comes from the scan cursor, and one node hiding this wallet's earlier
  // MINTs would have it reuse a key. With more than one node configured, another node must have confirmed the scan,
  // and two must agree now (item 7).
  if (secondNodeRequired()) {
    if (cursor.rootConfirmed !== true) {
      throw codedError('MINT_SCAN_UNCONFIRMED', 'MINT waits until another node confirms the wallet scan');
    }
    requireSecondNode(cursor, agreeingNodes);
  }
  const { carrier, funding } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings);
  const referral = await mintReferralInput(summary, statusView, () => builderUtxo(carrier).witnessUtxo.scriptHex,
    ACTIVE_NETWORK);
  const walletBrowser = await loadWalletBrowser();
  const draft = await walletBrowser.buildMint({
    requestedShares: shares,
    fundingUtxos: funding.map(builderUtxo),
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
    walletSeedHex: derived.seed,
    mintKeyIndex: cursor.nextMintKeyIndex,
    ...mintReferrerOption(summary.mintReferralCode ?? ''),
    ...referral.options,
  });
  // A stop before any signing request gives the draft's key index back (validator 97a1c6855); after one, it stays used.
  checkUnsignedMint(walletBrowser, draft, () => {
    if (referral.btc) requireSeenMintReferral(summary, draft.mintReferral, referral.requestedReferrerPk);
    requireConfirmedMintTerms(summary, draft);
  });
  walletBrowser.markMintKeyIndexSigning(draft);
  yield* sendAndFollow(backend, await backend.sign(draft.psbts, draft.signingPlan));
}

// CLAIM of one batch of this wallet's pending entitlements (claim-batches.ts): each owner proves its key — a MINT's
// buyer key from its key index, the wallet identity for a referral reward — and the note goes to a fresh buyer key.
async function *nodeClaim(summary: TransactionSummary, recordIds: readonly string[]): AsyncGenerator<TransactionState> {
  const derived = connectedWallet();
  const { backend } = await nodeWriteBackend('CLAIM');
  const [statusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(),
    backend.feeRate(),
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
    yield* nodeMint(summary, summary.mintShares);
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
    const batch = summary.referrerRegistrationOwnerPks;
    yield* batch
      ? nodeReferrerRegistrations(summary.referrerPayoutAddress, batch)
      : nodeReferrerRegistration(summary.referrerPayoutAddress, summary.referrerRegistrationOwnerPk);
    return;
  }
  if (summary.kind === 'transfer' && summary.transferRecipient !== undefined
    && summary.transferAmountAtomic !== undefined && summary.transferPrivacyMode !== undefined) {
    if (summary.transferPrivacyMode === 'semi') yield { status: 'proving' };
    yield* nodeTransfer(summary.transferRecipient, summary.transferAmountAtomic, summary.transferPrivacyMode,
      summary.transferRelayQuote && summary.transferRelayNodeUrl
        ? { quote: summary.transferRelayQuote, nodeUrl: summary.transferRelayNodeUrl,
          relayNodeChecked: summary.transferRelayNodeChecked ?? false,
          expiresAt: summary.transferRelayExpiresAt ?? 0,
          creditsNeeded: summary.transferRelayCreditsNeeded }
        : undefined);
    return;
  }
  if (summary.kind === 'voucher-buy' && summary.voucherBuyCount !== undefined) {
    yield* nodeVoucherBuy(summary.voucherBuyCount, summary.outputs[0]?.amount);
    return;
  }
  if (summary.kind === 'voucher-transfer' && summary.voucherTransferRecipient !== undefined
    && summary.voucherTransferCount !== undefined && summary.voucherTransferPrivacyMode !== undefined) {
    yield* nodeVoucherTransfer(summary);
    return;
  }
  if (summary.kind === 'list' || summary.kind === 'buy' || summary.kind === 'cancel') {
    if (summary.kind === 'list' && summary.marketPrivacyMode === 'semi') yield { status: 'proving' };
    yield* runNodeMarketTransaction(summary);
    return;
  }
  if (summary.kind === 'stake') {
    yield { status: 'proving' };
    yield* nodeStake(summary.stakePayoutAddress, summary.stakeNodePublicKey, summary.outputs[0]?.amount);
    return;
  }
  if (summary.kind === 'unstake' && summary.unstakeStakeTxid !== undefined
    && summary.unstakeSignature !== undefined) {
    yield* nodeUnstake(summary.unstakeStakeTxid, summary.unstakeSignature, summary.outputs[0]?.amount);
    return;
  }
  yield { status: 'failed', reason: { code: 'READ_ONLY', messageKey: 'errors.nodeReadOnly' } };
}

export async function *runNodeTransaction(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  try {
    const wallet = getNodeWallet();
    if (wallet) {
      yield* runWithWalletLiveness(wallet.adapter, wallet.account.address, () => dispatchNodeTransaction(summary));
    } else {
      yield* dispatchNodeTransaction(summary);
    }
  } catch (error) {
    yield failedState(error);
  }
}
