// A nodes-mode MINT: built in the browser, signed by the connected extension, sent through the agreeing nodes and
// followed until it confirms; a MINT that pays a referrer is then checked for having bought what was confirmed.
import type { TransactionState, TransactionSummary } from '../api/types';
import { readNodeWalletSpendState } from '../api/node-wallet-balance';
import { mintEnded, mintStartState } from '../mint/mint-start';
import { BTC_10PCT, mintEconomics } from '../mint/referral-mode';
import { ACTIVE_NETWORK } from '../node/network';
import { mintParameters, mintStartHeight } from '../node/network-params';
import { mintReferrerOption } from '../referral/referral-code';
import type { DerivedWallet } from './key-derivation';
import { requireConfirmedMintTerms } from './mint-confirmed-terms';
import { signMintOnFreeKeyIndex } from './mint-key-index';
import { mintReferralInput, mintReferralOutcome, requireSeenMintReferral } from './mint-referral-btc';
import { addMintReferralRecord, changeMintReferralRecord, otherReferrerInFlight, readMintReferralRecords }
  from './mint-referral-records';
import { mintReferralShortfall, readMintReferralResult, settleMintReferralRecords } from './mint-referral-result';
import { codedError, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { nodeWriteBackend } from './node-tx-backend';
import { requireSecondNode, secondNodeRequired } from './second-node-rule';
import { sentMarkOf } from './sent-transaction-error';
import { loadWalletBrowser } from './wallet-browser-loader';
import { builderUtxo } from './wallet-utxos';

type Backend = Awaited<ReturnType<typeof nodeWriteBackend>>['backend'];

// MINT pays from the wallet's outputs and funds the payload carrier from a separate one.
export async function *nodeMint(
  derived: DerivedWallet, summary: TransactionSummary, shares: number,
): AsyncGenerator<TransactionState> {
  const { backend, agreeingNodes } = await nodeWriteBackend('MINT');
  const [statusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(),
    backend.feeRate(summary.confirmedFeeRateSatPerVb),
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
  const carrierSigningPubKeyHex = await backend.carrierSigningPubKeyHex();
  const keys = { ownerPk: derived.ownerPk, scanIndex: cursor.nextMintKeyIndex };
  const wallet = { network: ACTIVE_NETWORK, ownerPk: derived.ownerPk };
  if (referral.btc) await settleMintReferralRecords(wallet, cursor.entitlements);
  const inFlight = referral.btc ? await readMintReferralRecords(wallet) : [];
  let paidReferrerPk: string | null = null;
  const signed = await signMintOnFreeKeyIndex(walletBrowser, keys, {
    build: (mintKeyIndex) => walletBrowser.buildMint({
      requestedShares: shares,
      fundingUtxos: funding.map(builderUtxo),
      carrierFundingUtxo: builderUtxo(carrier),
      carrierSigningPubKeyHex,
      feeRateSatVb: fee.feeRateSatPerVb,
      statusView,
      walletSeedHex: derived.seed,
      mintKeyIndex,
      ...mintReferrerOption(summary.mintWithoutReferral ? '' : summary.mintReferralCode ?? ''),
      ...referral.options,
    }),
    check: (draft) => {
      if (referral.btc) {
        paidReferrerPk = mintReferralOutcome(draft.mintReferral).referrerPk;
        if (paidReferrerPk !== null && otherReferrerInFlight(inFlight, paidReferrerPk)) {
          throw codedError('MINT_REFERRAL_IN_FLIGHT', 'an unconfirmed MINT of this wallet pays another referrer');
        }
        requireSeenMintReferral(summary, draft.mintReferral, referral.requestedReferrerPk);
      }
      requireConfirmedMintTerms(summary, draft);
    },
    sign: (draft) => backend.sign(draft.psbts, draft.signingPlan),
  });
  if (paidReferrerPk === null) {
    yield* sendAndFollow(backend, signed);
    return;
  }
  await referral.requireUnchanged();
  yield* sendReferredMint(backend, signed, wallet, { referrerPk: paidReferrerPk,
    expectedAtomic: (BigInt(shares) * mintEconomics(BTC_10PCT).atomicPerShare).toString() });
}

// Keeps a record of the MINT while its result is open (mint-referral-records.ts). Once it confirms, the record goes, or
// stays with the shortfall for its notice when the referral was not established at the MINT's place in the chain.
async function *sendReferredMint(backend: Backend, signed: readonly string[],
  wallet: Parameters<typeof addMintReferralRecord>[0], mint: { referrerPk: string; expectedAtomic: string },
): AsyncGenerator<TransactionState> {
  const id = await addMintReferralRecord(wallet, mint);
  let possiblySent = false;
  try {
    for await (const state of sendAndFollow(backend, signed, (txid) => changeMintReferralRecord(wallet, id, { txid }),
      undefined, undefined, () => { possiblySent = true; })) {
      if (state.status !== 'confirmed') {
        yield state;
        continue;
      }
      const result = await readMintReferralResult(state.txid, state.height).catch(() => null);
      const shortfall = result && mintReferralShortfall(result, mint.expectedAtomic);
      // Without a result the record stays: the notice asks again.
      if (result) await changeMintReferralRecord(wallet, id, shortfall ? { shortfall } : null);
      yield shortfall ? { ...state, mintShortfall: shortfall } : state;
    }
  } catch (error) {
    // Never sent, or the node refused it: no later MINT has to wait for it.
    if (!possiblySent && sentMarkOf(error) === undefined) await changeMintReferralRecord(wallet, id, null);
    throw error;
  }
}
