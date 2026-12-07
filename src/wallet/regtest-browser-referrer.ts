// R3 on regtest: a referrer (the owner of this page's first MINT) sets or changes its payout address with a
// registration-only CLAIM (buildReferrerRegistration), proven with claim_owner for that owner. Changes must be at
// least 144 blocks apart; the builder refuses an earlier one with REFERRER_PAYOUT_CHANGE_TOO_SOON. The referrer's
// payoutSeq comes from the node first (confirmReferrerPayoutSeq).
import { getRegtestSeedHex, republishRegtestStatus } from './regtest-client';
import {
  finalizeAndBroadcast,
  loadWalletContext,
  regtestNode,
  walletSigning,
  withoutAddress,
} from './regtest-browser-tx';
import { confirmReferrerPayoutSeq } from './referrer-payout-seq';
import { regtestWallet } from './regtest-wallet-state';
import { proofBytes } from './proof-sources';
import { loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';
import { stakePayoutScriptHex } from './stake-address';

type ReferrerRecord = { payoutScriptHex?: string | null };

const pendingChanges = new Map<string, { ownerId: string; scriptHex: string }>();

// buildStatusView keys referrers by owner in a Map.
function referrerRecord(statusView: Record<string, unknown>, ownerId: string): ReferrerRecord | undefined {
  return (statusView.referrers as Map<string, ReferrerRecord> | undefined)?.get(ownerId);
}

export async function buildRegtestPayoutChange(payoutAddress: string) {
  const [owner] = regtestWallet.mintOwners;
  if (!owner) throw new Error('mint before registering a referral payout address');
  const scriptHex = stakePayoutScriptHex(payoutAddress.trim(), 'regtest');
  const context = await loadWalletContext();
  // The regtest node is the only node; it has no stake, so its endpoint names none.
  const node = await regtestNode();
  const confirmed = await confirmReferrerPayoutSeq(
    [{ stakeId: 'regtest-local-node', apiUrl: node.url, lastDigestHeight: 0 }],
    owner.buyerPk,
  );
  const [funding] = context.fundingUtxos;
  const walletBrowser = await loadWalletBrowser();
  const args = {
    registrationOwnerId: owner.buyerPk,
    referrerPayoutScriptHex: scriptHex,
    confirmedPayoutSeq: confirmed.payoutSeq,
    recordIds: [],
    carrierFundingUtxo: withoutAddress(funding),
    carrierSigningPubKeyHex: context.carrierSigningPubKeyHex,
    feeRateSatVb: context.feeRateSatVb,
    statusView: context.statusView,
  };
  const prepared = await walletBrowser.prepareClaim(args);
  const deriveMintKey = await loadDeriveMintOneTimeKeyFromSeed();
  const ownerKey = await deriveMintKey({ seedHex: getRegtestSeedHex(), keyIndex: owner.keyIndex });
  const proof = await walletBrowser.createClaimOwnerProofInBrowser({
    ownerId: owner.buyerPk,
    claimPayloadHash: String(prepared.claimPayloadHash),
    spendSecret: ownerKey.buyerSpendSecret,
    wasmUrl: await proofBytes('claim-owner', 'wasm'),
    zkeyUrl: await proofBytes('claim-owner', 'zkey'),
    verificationKey: (context.statusView.proofKeys as { claimOwner?: unknown } | undefined)?.claimOwner,
  });
  const draft = await walletBrowser.buildReferrerRegistration({
    ...args,
    proofResults: [{ ownerId: owner.buyerPk, proof }],
  });
  const signing = walletSigning(draft);
  pendingChanges.set(signing.draftId, { ownerId: owner.buyerPk, scriptHex });
  // agreedNodes 1: the page says the payout sequence was checked by one node only.
  return { ...signing, payoutSeqAgreedNodes: confirmed.agreedNodes };
}

export async function finalizeRegtestPayoutChange(draftId: string, signedPsbts: string[]) {
  const pending = pendingChanges.get(draftId);
  if (!pending) throw new Error('unknown payout change draft');
  const result = await finalizeAndBroadcast(signedPsbts);
  // Accepted when replay now records the new script for this referrer.
  const { statusView } = await loadWalletContext();
  if (referrerRecord(statusView, pending.ownerId)?.payoutScriptHex?.toLowerCase() !== pending.scriptHex.toLowerCase()) {
    throw new Error('CLAIM replay did not record the new referral payout address');
  }
  pendingChanges.delete(draftId);
  return {
    ...(republishRegtestStatus() ?? result),
    payoutChange: {
      txid: result.broadcast.txids.at(-1) as string,
      height: result.broadcast.height,
      acceptedByReplay: true,
      stateRoot: result.broadcast.stateRoot,
    },
  };
}
