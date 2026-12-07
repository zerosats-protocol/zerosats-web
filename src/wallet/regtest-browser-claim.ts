// Regtest CLAIM built and proven in the browser: the owner keys come from this wallet's seed, the claim_owner proofs
// from createClaimOwnerProofInBrowser, the transactions from prepareClaim/buildClaim.
import { getRegtestSeedHex, republishRegtestStatus } from './regtest-client';
import { finalizeAndBroadcast, loadWalletContext, walletSigning, withoutAddress } from './regtest-browser-tx';
import { MAX_CLAIM_RECORDS } from 'zerosats-validator/consensus/params';
import { MAX_CLAIM_OWNERS } from 'zerosats-validator/consensus/params';
import { regtestWallet, type BrowserNote, type UnclaimedMint } from './regtest-wallet-state';
import { proveClaimOwners } from './claim-owner-proofs';
import { loadDeriveBuyerOneTimeKeyFromSeed, loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';

type PendingClaim = {
  mints: UnclaimedMint[];
  recordIds: string[];
  recipient: { buyerPk: string; buyerSpendSecret: string };
  valueAtomic: string;
  credits: string;
  commitment: string;
};

const pendingClaims = new Map<string, PendingClaim>();

export async function buildRegtestClaim() {
  // More MINT owners than one CLAIM carries are claimed over several CLAIMs.
  const mints = regtestWallet.unclaimedMints.slice(0, MAX_CLAIM_OWNERS);
  if (mints.length === 0) throw new Error('mint before claiming');
  const seedHex = getRegtestSeedHex();
  const context = await loadWalletContext();
  const deriveMintKey = await loadDeriveMintOneTimeKeyFromSeed();
  const ownerKeys = await Promise.all(mints.map((mint) => deriveMintKey({ seedHex, keyIndex: mint.keyIndex })));
  const ownerIds = new Set(ownerKeys.map((key) => String(key.buyerPk)));
  const recordIds = context.pendingEntitlements
    .filter((row) => ownerIds.has(row.ownerId) && !row.claimed)
    .map((row) => row.id);
  if (recordIds.length === 0 || recordIds.length > MAX_CLAIM_RECORDS) {
    throw new RangeError(`CLAIM requires 1 to ${MAX_CLAIM_RECORDS} replayed entitlement records`);
  }
  const walletBrowser = await loadWalletBrowser();
  const recipientIndex = walletBrowser.createRandomBuyerKeyIndex();
  const deriveBuyerKey = await loadDeriveBuyerOneTimeKeyFromSeed();
  const recipient = await deriveBuyerKey({ seedHex, keyIndex: recipientIndex });
  const [funding] = context.fundingUtxos;
  const args = {
    recordIds,
    recipient: { ownerPk: recipient.buyerPk, buyerKeyIndex: recipientIndex },
    carrierFundingUtxo: withoutAddress(funding),
    carrierSigningPubKeyHex: context.carrierSigningPubKeyHex,
    feeRateSatVb: context.feeRateSatVb,
    statusView: context.statusView,
  };
  const prepared = await walletBrowser.prepareClaim(args);
  const verificationKey = (context.statusView.proofKeys as { claimOwner?: unknown } | undefined)?.claimOwner;
  const owners = ownerKeys.map((key) => ({ ownerId: String(key.buyerPk), spendSecret: key.buyerSpendSecret }));
  const proofResults = await proveClaimOwners(owners, String(prepared.claimPayloadHash), verificationKey);
  const draft = await walletBrowser.buildClaim({ ...args, proofResults });
  const signing = walletSigning(draft);
  pendingClaims.set(signing.draftId, {
    mints,
    recordIds,
    recipient: { buyerPk: recipient.buyerPk, buyerSpendSecret: recipient.buyerSpendSecret },
    valueAtomic: String(draft.valueAtomic),
    credits: String(draft.credits),
    commitment: String(draft.commitment),
  });
  return signing;
}

export async function finalizeRegtestClaim(draftId: string, signedPsbts: string[]) {
  const pending = pendingClaims.get(draftId);
  if (!pending) throw new Error('unknown CLAIM draft');
  const result = await finalizeAndBroadcast(signedPsbts);
  const { broadcast } = result;
  const claimedIds = new Set(broadcast.pendingEntitlements.filter((row) => row.claimed).map((row) => row.id));
  if (!pending.recordIds.every((recordId) => claimedIds.has(recordId))) {
    throw new Error('CLAIM replay rejected: selected entitlements remain unclaimed');
  }
  const txid = broadcast.txids.at(-1) as string;
  // rho and commitment of a CLAIM note are public; the node's note scan reports them with the CLAIM.
  const claimNote = broadcast.block.claims?.find((claim) => claim.txid === txid)?.note;
  if (!claimNote || claimNote.commitment !== pending.commitment
    || !broadcast.block.leaves.includes(pending.commitment)) {
    throw new Error('CLAIM replay did not add the note commitment this wallet built');
  }
  pendingClaims.delete(draftId);
  // CLAIM notes carry no salt (s = 0); rho comes from the CLAIM txid.
  const note: BrowserNote = {
    ownerPk: pending.recipient.buyerPk,
    spendSecret: pending.recipient.buyerSpendSecret,
    valueAtomic: pending.valueAtomic,
    credits: pending.credits,
    rho: claimNote.rho,
    s: '0',
    commitment: pending.commitment,
    txid,
  };
  regtestWallet.notes.push(note);
  regtestWallet.unclaimedMints = regtestWallet.unclaimedMints.filter((mint) => !pending.mints.includes(mint));
  return {
    ...(republishRegtestStatus() ?? result),
    claim: {
      txid,
      height: broadcast.height,
      acceptedByReplay: true,
      stateRoot: broadcast.stateRoot,
      commitment: pending.commitment,
    },
  };
}
