// Registration-only CLAIM: the selected referral code's MINT buyer key proves ownership, with no records redeemed.
import type { TransactionState } from '../api/types';
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { ACTIVE_NETWORK } from '../node/network';
import { loadOwnReferralCode } from '../referral/load-own-referral-code';
import type { OwnReferralIdentity } from '../referral/referral-code';
import { findReferrerRecord } from '../referral/referrer-record';
import { proveClaimOwners } from './claim-owner-proofs';
import { codedError, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { nodeWriteBackend } from './node-tx-backend';
import { confirmReferrerPayoutSeq } from './referrer-payout-seq';
import { getActiveDerivedWallet } from './key-derivation';
import { loadDeriveBuyerOneTimeKeyFromSeed, loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';
import { afterSent } from './sent-transaction-error';
import { stakePayoutScriptHex } from './stake-address';
import { builderUtxo, type FundingUtxo } from './wallet-utxos';
import { clearPendingReferrerRegistration, setPendingReferrerRegistration } from './pending-referrer-registration';

export function referralPayoutScriptHex(address: string): string {
  let scriptHex: string;
  try {
    scriptHex = stakePayoutScriptHex(address, ACTIVE_NETWORK);
  } catch {
    throw codedError('REFERRER_PAYOUT_NOT_TAPROOT', 'use a Taproot address on this network');
  }
  if (!/^5120[0-9a-f]{64}$/i.test(scriptHex)) {
    throw codedError('REFERRER_PAYOUT_NOT_TAPROOT', 'use a Taproot address on this network');
  }
  return scriptHex.toLowerCase();
}

export function assertRegistrationNeeded(statusView: Record<string, unknown>, ownerPk: string,
  scriptHex: string): void {
  const record = findReferrerRecord(statusView.referrers, ownerPk);
  if (record?.eligible !== true) {
    throw codedError('BUY_REFERRAL_NOT_ELIGIBLE', 'this referrer is not eligible');
  }
  const current = record.payoutScriptHex;
  if (typeof current === 'string' && current.toLowerCase() === scriptHex) {
    throw codedError('REFERRER_PAYOUT_UNCHANGED', 'this payout address is already registered');
  }
}

export function assertRegisteredPayout(statusView: Record<string, unknown>, ownerPk: string, scriptHex: string): void {
  const actual = findReferrerRecord(statusView.referrers, ownerPk)?.payoutScriptHex;
  if (typeof actual !== 'string' || actual.toLowerCase() !== scriptHex) {
    throw codedError('REFERRER_REGISTRATION_NOT_RECORDED', 'confirmed CLAIM did not record the payout address');
  }
}

// Right after confirmation only the first node has surely reached the confirming block; the agreed status view may
// lag by a block or report disagreement for a moment. Retry for a while; a registration still unseen afterwards stays
// pending in the panel (it clears when the referral selection shows the script) rather than being reported as failed.
export async function waitForRegisteredPayout(
  readStatusView: () => Promise<Record<string, unknown>>,
  ownerPk: string,
  scriptHex: string,
  options: { attempts?: number; delayMs?: number; wait?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const attempts = options.attempts ?? 30;
  const delayMs = options.delayMs ?? 3_000;
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolveWait) => setTimeout(resolveWait, ms)));
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      assertRegisteredPayout(await readStatusView(), ownerPk, scriptHex);
      return true;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== 'REFERRER_REGISTRATION_NOT_RECORDED' && code !== 'NODE_DISAGREEMENT') throw error;
    }
    if (attempt + 1 < attempts) await wait(delayMs);
  }
  return false;
}

async function referralOwnerKey(seedHex: string, identity: OwnReferralIdentity) {
  const key = 'keySource' in identity
    ? await (await loadDeriveBuyerOneTimeKeyFromSeed())({ seedHex, keyIndex: identity.keyIndex })
    : await (await loadDeriveMintOneTimeKeyFromSeed())({ seedHex, keyIndex: identity.keyIndex });
  if (String(key.buyerPk) !== identity.ownerPk) {
    throw codedError('REFERRER_OWNER_CHANGED', 'a referral key no longer matches its identity');
  }
  return key;
}

export async function *nodeReferrerRegistration(
  payoutAddress: string,
  expectedOwnerPk: string,
  confirmedFeeRate: number | undefined,
): AsyncGenerator<TransactionState> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const scriptHex = referralPayoutScriptHex(payoutAddress);
  const selected = await loadOwnReferralCode(ACTIVE_NETWORK);
  if (!selected || selected.ownerPk !== expectedOwnerPk) {
    throw codedError('REFERRER_OWNER_CHANGED', 'the selected referral code changed');
  }
  const { backend } = await nodeWriteBackend('CLAIM');
  const [nodeSet, fee, utxos, cursor] = await Promise.all([
    getAgreeingNodesForWallet(), backend.feeRate(confirmedFeeRate), backend.fundingUtxos(), readNodeWalletCursor(),
  ]);
  if (nodeSet.writesPaused) throw codedError('NODE_DISAGREEMENT', 'nodes disagree on the chain state');
  const confirmed = await confirmReferrerPayoutSeq(nodeSet.nodes.map((node) => ({
    stakeId: node.url, apiUrl: node.url, lastDigestHeight: node.height,
  })), selected.ownerPk);
  const statusView = await backend.statusView();
  assertRegistrationNeeded(statusView, selected.ownerPk, scriptHex);
  const { carrier } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings);
  const args = {
    registrationOwnerId: selected.ownerPk,
    referrerPayoutScriptHex: scriptHex,
    confirmedPayoutSeq: confirmed.payoutSeq,
    recordIds: [],
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
  };
  const walletBrowser = await loadWalletBrowser();
  // prepareClaim runs the validator's conflict and grace checks before proof generation or signing.
  const prepared = await walletBrowser.prepareClaim(args);
  const ownerKey = await referralOwnerKey(derived.seed, selected);
  const proofResults = await proveClaimOwners(
    [{ ownerId: selected.ownerPk, spendSecret: ownerKey.buyerSpendSecret }],
    String(prepared.claimPayloadHash),
    (statusView.proofKeys as { claimOwner?: unknown } | undefined)?.claimOwner,
  );
  const draft = await walletBrowser.buildReferrerRegistration({ ...args, proofResults });
  for await (const state of sendAndFollow(backend, await backend.sign(draft.psbts, draft.signingPlan))) {
    if (state.status === 'mempool') {
      setPendingReferrerRegistration({ ownerPk: selected.ownerPk, scriptHex, txid: state.txid });
    }
    if (state.status === 'confirmed'
      && await afterSent(state.txid,
        () => waitForRegisteredPayout(() => backend.statusView(), selected.ownerPk, scriptHex))) {
      clearPendingReferrerRegistration(selected.ownerPk);
    }
    if (state.status === 'failed') clearPendingReferrerRegistration(selected.ownerPk);
    yield state;
  }
}

// One signing step registers the same payout address for several of the wallet's referral identities: the validator
// chains one registration CLAIM per identity from a single wallet output (buildReferrerRegistrations). Every identity
// is checked, proven and built before anything is signed, so a failure registers none of them.
export async function *nodeReferrerRegistrations(
  payoutAddress: string,
  ownerPks: readonly string[],
  confirmedFeeRate: number | undefined,
): AsyncGenerator<TransactionState> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const walletBrowser = await loadWalletBrowser();
  const maxOwners = Number(walletBrowser.MAX_REFERRER_REGISTRATIONS_PER_BATCH);
  if (ownerPks.length < 1 || ownerPks.length > maxOwners || new Set(ownerPks).size !== ownerPks.length) {
    throw codedError('REFERRER_OWNER_CHANGED', `register one to ${maxOwners} different referral identities at once`);
  }
  const scriptHex = referralPayoutScriptHex(payoutAddress);
  const own = await loadOwnReferralCode(ACTIVE_NETWORK);
  const identities = ownerPks.map((ownerPk) => {
    const identity = own?.identities.find((candidate) => candidate.ownerPk === ownerPk);
    if (!identity) {
      throw codedError('REFERRER_OWNER_CHANGED', 'a selected referral identity is no longer in the wallet');
    }
    return identity;
  });
  const { backend } = await nodeWriteBackend('CLAIM');
  const [nodeSet, fee, utxos, cursor] = await Promise.all([
    getAgreeingNodesForWallet(), backend.feeRate(confirmedFeeRate), backend.fundingUtxos(), readNodeWalletCursor(),
  ]);
  if (nodeSet.writesPaused) throw codedError('NODE_DISAGREEMENT', 'nodes disagree on the chain state');
  const endpoints = nodeSet.nodes.map((node) => ({
    stakeId: node.url, apiUrl: node.url, lastDigestHeight: node.height,
  }));
  const confirmedPayoutSeqs: Record<string, string> = {};
  for (const identity of identities) {
    confirmedPayoutSeqs[identity.ownerPk] = (await confirmReferrerPayoutSeq(endpoints, identity.ownerPk)).payoutSeq;
  }
  const statusView = await backend.statusView();
  for (const identity of identities) assertRegistrationNeeded(statusView, identity.ownerPk, scriptHex);
  const { carrier } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings, identities.length);
  const options = {
    registrationOwnerIds: identities.map((identity) => identity.ownerPk),
    referrerPayoutScriptHex: scriptHex,
    confirmedPayoutSeqs,
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
  };
  const prepared = await walletBrowser.prepareReferrerRegistrations(options);
  const claimOwnerKey = (statusView.proofKeys as { claimOwner?: unknown } | undefined)?.claimOwner;
  const proofResults = [];
  for (const row of prepared) {
    const identity = identities.find((candidate) => candidate.ownerPk === row.ownerId)!;
    const ownerKey = await referralOwnerKey(derived.seed, identity);
    proofResults.push(...await proveClaimOwners(
      [{ ownerId: identity.ownerPk, spendSecret: ownerKey.buyerSpendSecret }],
      String(row.claimPayloadHash),
      claimOwnerKey,
    ));
  }
  const draft = await walletBrowser.buildReferrerRegistrations({ ...options, proofResults });
  const signed = await backend.sign(draft.psbts, draft.signingPlan as Parameters<typeof backend.sign>[1]);
  for await (const state of sendAndFollow(backend, signed)) {
    if (state.status === 'mempool') {
      for (const identity of identities) {
        setPendingReferrerRegistration({ ownerPk: identity.ownerPk, scriptHex, txid: state.txid });
      }
    }
    if (state.status === 'confirmed') {
      for (const identity of identities) {
        if (await afterSent(state.txid,
          () => waitForRegisteredPayout(() => backend.statusView(), identity.ownerPk, scriptHex))) {
          clearPendingReferrerRegistration(identity.ownerPk);
        }
      }
    }
    if (state.status === 'failed') {
      for (const identity of identities) clearPendingReferrerRegistration(identity.ownerPk);
    }
    yield state;
  }
}
