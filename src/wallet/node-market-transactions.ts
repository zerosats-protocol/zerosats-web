import type { TransactionState, TransactionSummary } from '../api/types';
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { getNodeMarketLots } from '../api/node-market-lots';
import { ACTIVE_NETWORK } from '../node/network';
import { canUseMarketReferralCode, checkCurrentMarketReferralCode } from '../market/referral-code';
import { getActiveDerivedWallet } from './key-derivation';
import { getNodeWallet } from './node-wallet';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from './view-key-indexes';
import { nodeWriteBackend } from './node-tx-backend';
import { agreedRawStatusView } from './tx-backend';
import { referralOwnerPk } from './referral-owner-pk';
import { loadWalletBrowser } from './wallet-browser-loader';
import { loadDeriveBuyerOneTimeKeyFromSeed } from './settlement-browser-loader';
import { listingRefHeight } from './list-ref-height';
import { proofBytes } from './proof-sources';
import { startListPresignsAfterBroadcast } from './list-presign-broadcast';
import { startPresignDelivery } from './anchor-presign-delivery';
import { rememberLocalListing } from './local-listings';
import { requireConfirmedListingBurn } from './listing-burn-check';
import {
  agreedMinimumLotSats, requireOpenCancelLots, requireVerifiedBuyLots, selectOwnedCancelListings,
} from './node-market-validation';
import { codedError, resolveSelectedInputs, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { builderUtxo, type FundingUtxo } from './wallet-utxos';
import { commitChangeOption, withCommitChangeFallback } from './reveal-funding';
import { assertListLotsMeetMinimum } from '../market/list-lot-limits';
import { stillBuyableLots } from './buy-lot-recheck';
import { checkedBuyDraft, requireConfirmedBuyTerms } from './buy-confirmed-terms';
import { followNoteSpend, spentCommitments } from './pending-note-spends';
import { readSpendableWalletNotes } from './spendable-wallet-notes';
import { requireSecondAgreeingNode } from './second-node-rule';

type RecordValue = Record<string, unknown>;
type MarketDraft = {
  psbts: string[];
  signingBatch: string[];
  signingPlan: Parameters<Awaited<ReturnType<typeof nodeWriteBackend>>['backend']['sign']>[1];
  anchorPresignPsbts: string[];
  outputs?: RecordValue[];
  // Read by the consensus check on the outputs about to be signed (verify-buy).
  decodedPayload?: unknown;
  outputCheck?: unknown;
};

function marketListingTxid(id: string): string {
  const separator = id.lastIndexOf(':');
  return separator < 0 ? id : id.slice(0, separator);
}

function marketLotIndex(id: string): number {
  const separator = id.lastIndexOf(':');
  if (separator < 0) return -1;
  const index = Number(id.slice(separator + 1));
  return Number.isSafeInteger(index) && index >= 0 ? index : -1;
}

export async function deriveBuyBuyerKey(seedHex: string, buyerKeyIndex: string) {
  const deriveBuyerKey = await loadDeriveBuyerOneTimeKeyFromSeed();
  return deriveBuyerKey({ seedHex, keyIndex: buyerKeyIndex });
}

function requireMarketStatusOpen(statusView: RecordValue) {
  const market = statusView.market as RecordValue | undefined;
  if (market?.open !== true && market?.marketOpen !== true
    && !Number.isSafeInteger((statusView.nodes as RecordValue | undefined)?.marketOpenedAtHeight)) {
    throw codedError('MARKET_CLOSED', 'the market is not open in the agreeing node status view');
  }
}

async function *nodeList(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  if (summary.marketPrivacyMode === undefined) {
    throw codedError('MARKET_PAYMENT_MODE_REQUIRED', 'choose how to pay LIST network fees');
  }
  if (summary.marketPrivacyMode === 'full') {
    throw codedError('RELAY_QUOTE_REQUIRED', 'full privacy LIST requires a relay quote');
  }
  const lotsAtomic = summary.marketLotsAtomic;
  if (summary.marketAmountAtomic === undefined || summary.marketParts === undefined
    || summary.marketPriceSatsPerZsat === undefined || lotsAtomic === undefined
    || lotsAtomic.length !== summary.marketParts
    || lotsAtomic.reduce((sum, lot) => sum + lot, 0n) !== summary.marketAmountAtomic) {
    throw codedError('TRANSACTION_SUMMARY_INVALID', 'LIST summary is missing its amount, lots, or price');
  }
  const { backend, rules } = await nodeWriteBackend('LIST');
  const [statusView, fee, utxos, { cursor, notes: spendable }, walletBrowser, agreeing] = await Promise.all([
    backend.statusView(), backend.feeRate(summary.confirmedFeeRateSatPerVb), backend.fundingUtxos(),
    readSpendableWalletNotes(derived), loadWalletBrowser(), getAgreeingNodesForWallet(),
  ]);
  requireMarketStatusOpen(statusView);
  const { carrier, funding } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings);
  const lots = lotsAtomic.map((valueAtomic) => ({
    valueAtomic: valueAtomic.toString(),
    unitPriceSats: Number(summary.marketPriceSatsPerZsat),
  }));
  assertListLotsMeetMinimum(lots, agreedMinimumLotSats(rules.ruleVersion));
  const selectedPlan = await walletBrowser.selectNotes({
    notes: spendable,
    amountAtomic: summary.marketAmountAtomic + (summary.burnAtomic ?? 0n),
  });
  if (selectedPlan.step !== 'SPEND') {
    throw codedError('TRANSFER_MERGE_REQUIRED', 'merge wallet notes before listing this amount');
  }
  if (cursor.noteTree === null) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'the local note tree is unavailable for LIST');
  }
  const inputs = await resolveSelectedInputs(selectedPlan.inputs, spendable, derived, cursor.notes);
  const keyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: derived.ownerPk });
  const changeViewKeyIndex = (await import('zerosats-validator/consensus/browser'))
    .nextViewKeyIndex(keyIndexes);
  const signingPubKeyHex = await backend.carrierSigningPubKeyHex();
  const refHeight = await listingRefHeight(statusView);
  const commonFor = (listFunding: readonly (typeof funding)[number][]) => ({
    lots,
    noteRoot: '1',
    changeCiphertextHex: '00'.repeat(176),
    sellerRefundPk: '1',
    sellerRefundViewPkHex: '00'.repeat(32),
    sellerRecognitionCiphertextHex: '00'.repeat(176),
    fundingUtxos: listFunding.map(builderUtxo),
    ...commitChangeOption(listFunding),
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: signingPubKeyHex,
    anchorSigningPubKeyHex: signingPubKeyHex,
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
    refHeight,
    // The user chose to pay the network fee with their own BTC (checked above); the validator needs that stated.
    privacyMode: 'semi_private' as const,
    feeMode: 'self' as const,
  });
  // The builder's funding check runs here, so this is where the commit-change fallback applies; later calls reuse it.
  let usedFunding: readonly (typeof funding)[number][] = funding;
  const prepared = await withCommitChangeFallback(funding, async (listFunding) => {
    const result = await walletBrowser.prepareList(commonFor(listFunding));
    usedFunding = listFunding;
    return result;
  });
  const common = commonFor(usedFunding);
  requireConfirmedListingBurn(prepared.burnsAtomic, summary.burnAtomic ?? 0n);
  const listingChange = await walletBrowser.createListingChangeInBrowser({
    inputs, noteTree: walletBrowser.createWalletNoteTree(cursor.noteTree as never), seedHex: derived.seed,
    vPubOutAtomic: prepared.vPubOutAtomic, changeViewKeyIndex, usedViewKeyIndexes: keyIndexes,
  });
  const preparedWithChange = await walletBrowser.prepareList({ ...common, ...listingChange });
  const listingProof = await walletBrowser.createListingProofInBrowser({
    listingChange, hbody: preparedWithChange.hbody,
    wasm: await proofBytes('transfer2x2-referral', 'wasm'),
    zkey: await proofBytes('transfer2x2-referral', 'zkey'),
    verificationKey: (statusView.proofKeys as RecordValue | undefined)?.listing,
  });
  const draft = await walletBrowser.buildList({ ...common, ...listingChange, listingProof }) as MarketDraft;
  const signedBatch = await backend.sign(draft.signingBatch, draft.signingPlan);
  const transactionSigned = signedBatch.slice(0, draft.psbts.length);
  const presigns = signedBatch.slice(draft.psbts.length).map((psbt, lotIndex) => ({ lotIndex, psbt }));
  const network = backend.network;
  const identity = { ownerPk: derived.ownerPk };
  const nodes = { nodeUrls: agreeing.nodes.map((node) => node.client.url), configuredCount: agreeing.configuredCount };
  const afterListBroadcast = async (revealTxid: string) => {
    await recordUsedViewKeyIndex(network, identity, listingChange.changeViewKeyIndex);
    await recordUsedViewKeyIndex(network, identity, listingChange.refundViewKeyIndex);
    await startListPresignsAfterBroadcast({ network, identity, revealTxid, presigns, ...nodes });
    await rememberLocalListing(network, identity, {
      id: revealTxid, amountAtomic: summary.marketAmountAtomic!,
      priceSatsPerZsat: summary.marketPriceSatsPerZsat!, lotCount: summary.marketParts!, status: 'pending',
    });
  };
  const afterListConfirmed = async () => void startPresignDelivery({ network, identity, ...nodes, confirmed: true });
  yield* followNoteSpend(spentCommitments(inputs), (onPossiblyBroadcast) => sendAndFollow(
    backend, transactionSigned, afterListBroadcast, undefined, afterListConfirmed, onPossiblyBroadcast));
}

async function *nodeBuy(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const { backend, agreeingNodes } = await nodeWriteBackend('BUY');
  const [statusView, fee, utxos, cursor, agreeing] = await Promise.all([
    backend.statusView(), backend.feeRate(summary.confirmedFeeRateSatPerVb), backend.fundingUtxos(),
    readNodeWalletCursor(), getAgreeingNodesForWallet(),
  ]);
  requireMarketStatusOpen(statusView);
  requireSecondAgreeingNode(agreeingNodes);
  const { ids: selectedIds, listedHeights } = await stillBuyableLots(summary);
  const referralCheck = await checkCurrentMarketReferralCode({
    code: summary.marketReferralCode ?? '', network: ACTIVE_NETWORK, statusView,
    payerAddress: getNodeWallet()?.account.address ?? '', buyerPk: derived.ownerPk,
  });
  if (!canUseMarketReferralCode(referralCheck.status)) {
    throw codedError(`BUY_REFERRAL_${referralCheck.status.toUpperCase().replaceAll('-', '_')}`,
      'referral code cannot be used for this BUY');
  }
  const walletBrowser = await loadWalletBrowser();
  const { carrier, funding } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings);
  const carrierSigningPubKeyHex = await backend.carrierSigningPubKeyHex();
  // A BUY consensus rejects forfeits the buyer's BTC: it is built only from state proven against the agreed root, and
  // its outputs are checked against consensus before signing (verify-buy loads only here, off the first screen).
  const { proveBuyInputs, verifyBuyOutputs, signOnlyAfterVerification } = await import('./verify-buy');
  const { createBuyProofDeps, REQUIRE_BUY_PROOF_DEPS } = await import('./verify-buy-deps');
  const clients = agreeing.nodes.map((node) => node.client);
  const deps = createBuyProofDeps(clients);
  const referrerPk = referralOwnerPk(summary.marketReferralCode ?? '');
  const selection = selectedIds.map((id) => ({ listingTxid: marketListingTxid(id), lotIndex: marketLotIndex(id) }));
  const proofOptions = {
    payerScriptHex: carrier.scriptHex, ...(referrerPk === undefined ? {} : { referrerPk }),
  };
  const proven = await proveBuyInputs({
    network: ACTIVE_NETWORK, selection,
    builtFrom: statusView,
    fetchLatestAgreedView: async () => await agreedRawStatusView(clients) as unknown as RecordValue,
    deps, requireProofDeps: REQUIRE_BUY_PROOF_DEPS, ...proofOptions,
  });
  requireConfirmedBuyTerms(summary, selection, proven.statusView, referralCheck.payoutScriptHex, listedHeights);
  // The presignatures are not chain state: each one is verified against the proven lot (anchor key, outpoint and the
  // seller's amount) before it is attached, so a presignature for other terms is refused.
  const selectedLots = await verifiedBuyLots(selectedIds, clients.map((client) => client.url), proven.statusView);
  // A fresh buyer key index per build: the validator consumes it before finding the funding short, so the retry
  // reused a spent one (M13, 12-01). Indexes are random and recorded on chain: an unused one is never missed.
  const draft = await withCommitChangeFallback(funding, async (buyerFunding) => {
    const buyerKeyIndex = walletBrowser.createRandomBuyerKeyIndex();
    const buyerKey = await deriveBuyBuyerKey(derived.seed, buyerKeyIndex);
    return await walletBrowser.buildBuy({ selectedLots, buyerUtxos: buyerFunding.map(builderUtxo),
      ...commitChangeOption(buyerFunding), carrierFundingUtxo: builderUtxo(carrier), carrierSigningPubKeyHex,
      walletSeedHex: derived.seed, buyerPk: buyerKey.buyerPk, buyerKeyIndex, statusView: proven.statusView,
      referralCode: summary.marketReferralCode ?? '', feeRateSatVb: fee.feeRateSatPerVb });
  }) as MarketDraft;
  const signed = await signOnlyAfterVerification(
    () => checkedBuyDraft(summary, draft, () => verifyBuyOutputs(proven, draft, deps, {
      lots: selection, ...proofOptions, requireProofDeps: REQUIRE_BUY_PROOF_DEPS,
    })),
    () => backend.sign(draft.psbts, draft.signingPlan),
  );
  yield* sendAndFollow(backend, signed);
}

export async function verifiedBuyLots(selectedIds: string[], nodeUrls: string[], statusView: RecordValue) {
  const { attachAnchorPresigs } = await loadWalletBrowser();
  const verifiedByNode = await Promise.all(nodeUrls.map(async (nodeUrl) => {
    const byListing = new Map<string, Set<number>>();
    for (const listingTxid of [...new Set(selectedIds.map(marketListingTxid))]) {
      // A node that cannot serve presignatures must not mask another node's locally verified copy.
      const lots = await attachAnchorPresigs({ nodeUrl, statusView, listingTxid }).catch(() => [] as number[]);
      byListing.set(listingTxid, new Set(lots));
    }
    return byListing;
  }));
  const agreedLots = new Map<string, Set<number>>();
  for (const id of selectedIds) {
    const listingTxid = marketListingTxid(id);
    const lotIndex = marketLotIndex(id);
    if (lotIndex < 0) continue;
    if (verifiedByNode.some((nodeLots) => nodeLots.get(listingTxid)?.has(lotIndex))) {
      agreedLots.set(listingTxid, new Set([...(agreedLots.get(listingTxid) ?? []), lotIndex]));
    }
  }
  return requireVerifiedBuyLots(selectedIds, agreedLots);
}

async function *nodeCancel(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  const cursor = await readNodeWalletCursor();
  const selectedLots = summary.marketCancelLots ?? [];
  const selectedIds = [...new Set(selectedLots.map((lot) => lot.listingTxid))];
  const listings = selectOwnedCancelListings(selectedIds, cursor.listings);
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const { backend } = await nodeWriteBackend('CANCEL');
  const [statusView, fee, walletBrowser, marketLots] = await Promise.all([
    backend.statusView(), backend.feeRate(summary.confirmedFeeRateSatPerVb), loadWalletBrowser(), getNodeMarketLots(),
  ]);
  requireMarketStatusOpen(statusView);
  const marketListings = (statusView.market as RecordValue).listings;
  if (!Array.isArray(marketListings)) {
    throw codedError('STATUS_VIEW_MISMATCH', 'market status has no listing records');
  }
  // AGENTS.md §3: check every selected anchor before signing any CANCEL in a multi-listing batch.
  requireOpenCancelLots(selectedLots, marketListings, marketLots);
  for (const [i, listing] of listings.entries()) {
    const listingTxid = String(listing.listingTxid).toLowerCase();
    const listingLots = selectedLots.filter((lot) => lot.listingTxid === listingTxid);
    const fundingUtxo = splitCarrierFunding(
      await backend.fundingUtxos(), statusView, fee.feeRateSatPerVb, cursor.listings,
    ).carrier;
    const anchorSigningPubKeyHex = await backend.carrierSigningPubKeyHex();
    const draft = walletBrowser.buildCancel({
      selectedLots: listingLots, fundingUtxo: builderUtxo(fundingUtxo),
      carrierSigningPubKeyHex: anchorSigningPubKeyHex, anchorSigningPubKeyHex,
      feeRateSatVb: fee.feeRateSatPerVb, statusView,
    }) as MarketDraft;
    const step = listings.length > 1 ? { kind: 'cancel' as const, number: i + 1, total: listings.length } : undefined;
    yield* sendAndFollow(backend, await backend.sign(draft.psbts, draft.signingPlan), undefined, step);
  }
}

export async function *runNodeMarketTransaction(summary: TransactionSummary): AsyncGenerator<TransactionState> {
  if (summary.kind === 'list') yield* nodeList(summary);
  else if (summary.kind === 'buy') yield* nodeBuy(summary);
  else if (summary.kind === 'cancel') yield* nodeCancel(summary);
}
