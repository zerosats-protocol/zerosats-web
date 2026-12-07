// What the regtest browser wallet knows about its own coins. It lives only in this page (secrets never go to the dev
// server); a reload starts empty, like a wallet before its first rescan.
import { ATOMIC_PER_ZSAT, ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { MAX_CLAIM_OWNERS } from 'zerosats-validator/consensus/params';
import { setRegtestStatusOverlay, type RegtestStatus } from './regtest-client';

export type BrowserNote = {
  ownerPk: string;
  spendSecret: string;
  valueAtomic: string;
  credits: string;
  rho: string;
  s: string;
  commitment: string;
  txid: string;
};

export type UnclaimedMint = { keyIndex: number; buyerPk: string; shares: number };

export const regtestWallet = {
  // MINT key indexes this page used; a real wallet finds them again with scanMintKeys.
  nextMintKeyIndex: 0,
  // Owner key of the last MINT; the wallet pages show the regtest flows for it.
  lastMintOwnerId: undefined as string | undefined,
  unclaimedMints: [] as UnclaimedMint[],
  // Every MINT this page made, claimed or not; a MINT owner is a referrer once registered (R3).
  mintOwners: [] as UnclaimedMint[],
  notes: [] as BrowserNote[],
  vouchersBought: 0,
};

export function pendingZsat(): number {
  const shares = regtestWallet.unclaimedMints.reduce((total, mint) => total + mint.shares, 0);
  return shares * Number(ZSAT_PER_SHARE);
}

export function availableZsat(): number {
  const atomic = regtestWallet.notes.reduce((total, note) => total + BigInt(note.valueAtomic), 0n);
  return Number(atomic / ATOMIC_PER_ZSAT);
}


// CLAIMs still needed for every unclaimed MINT owner of this page (the guided flow's remaining steps).
export function remainingClaimSteps(): number {
  return Math.ceil(regtestWallet.unclaimedMints.length / MAX_CLAIM_OWNERS);
}

// The R3 referrer of this page: the owner of its first MINT.
export function regtestReferrerOwnerId(): string | null {
  return regtestWallet.mintOwners[0]?.buyerPk ?? null;
}

// The dev server knows the chain, not the wallet: balances come from what this page holds.
setRegtestStatusOverlay((status: RegtestStatus) => ({
  ...status,
  pending: pendingZsat(),
  available: availableZsat(),
  ownerId: regtestWallet.lastMintOwnerId ?? status.ownerId,
  vouchersBought: regtestWallet.vouchersBought,
}));
