import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { getNodeClient } from '../api/node-data-source';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import {
  loadDeriveBuyerOneTimeKeyFromSeed,
  loadDeriveMintOneTimeKeyFromSeed,
} from '../wallet/settlement-browser-loader';
import { loadWalletBrowser } from '../wallet/wallet-browser-loader';
import { walletStatusView, type StatusViewRaw } from '../wallet/wallet-status-view';
import { selectMainReferralIdentity, selectOwnReferralIdentities, type OwnReferralIdentity } from './referral-code';
import { findReferrerRecord, isReferrerTable } from './referrer-record';
import { readMainReferralPin } from './main-referral-pin';
import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';

// One of the wallet's referral identities and the payout script the status view has for it.
export type OwnReferralIdentityStatus = OwnReferralIdentity & { payoutScriptHex: string | null };

export type OwnReferralSelection = (OwnReferralIdentity & {
  // Every referral identity of the wallet, the selected (main) one first.
  identities: OwnReferralIdentityStatus[];
  payoutScriptHex: string | null;
  payoutAddress: string | null;
  registrationHeight: number | null;
  changedAtHeight: number | null;
  statusHeight: number;
}) | null;

// The connected wallet's main referral code (selectMainReferralIdentity) and all its referral identities. Every page
// reads the wallet's own code through here. Throws when no wallet is connected or the status view has no referrer data.
export async function loadOwnReferralCode(network: ZsatNetwork): Promise<OwnReferralSelection> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw new Error('wallet is not connected');
  const [cursor, client] = await Promise.all([readNodeWalletCursor(), getNodeClient()]);
  const raw = await client.statusViewRaw();
  const referrers = walletStatusView(raw as unknown as StatusViewRaw, network).referrers;
  if (!isReferrerTable(referrers)) {
    throw new Error('referrer data unavailable');
  }
  const [deriveMintKey, deriveBuyKey, walletBrowser] = await Promise.all([
    loadDeriveMintOneTimeKeyFromSeed(), loadDeriveBuyerOneTimeKeyFromSeed(), loadWalletBrowser(),
  ]);
  const identities = await selectOwnReferralIdentities({
    network,
    seedHex: derived.seed,
    viewPk: derived.viewPk,
    nextMintKeyIndex: cursor.nextMintKeyIndex,
    entitlements: cursor.entitlements,
    scanGapLimit: walletBrowser.MINT_KEY_SCAN_GAP_LIMIT,
    referrers,
    deriveMintKey,
    notes: cursor.notes,
    deriveBuyKey,
  });
  const payoutScriptOf = (ownerPk: string) => {
    const script = findReferrerRecord(referrers, ownerPk)?.payoutScriptHex;
    return typeof script === 'string' ? script : null;
  };
  const mainPin = await readMainReferralPin({ network, ownerPk: derived.ownerPk, seedHex: derived.seed },
    identities.map((identity) => identity.ownerPk));
  const selection = selectMainReferralIdentity(identities, {
    pinnedOwnerPk: mainPin.pinnedOwnerPk,
    hasPayoutAddress: (identity) => payoutScriptOf(identity.ownerPk) !== null,
  });
  if (!selection) return null;
  // The first main code this device shows (or registers, which shows it first) stays the main code from then on.
  if (!mainPin.stored) await mainPin.pin(selection.ownerPk);
  const payout = findReferrerRecord(referrers, selection.ownerPk);
  const payoutScriptHex = payoutScriptOf(selection.ownerPk);
  return {
    ...selection,
    identities: [selection, ...identities.filter((identity) => identity !== selection)]
      .map((identity) => ({ ...identity, payoutScriptHex: payoutScriptOf(identity.ownerPk) })),
    payoutScriptHex,
    payoutAddress: payoutScriptHex ? scriptHexToBitcoinAddress(payoutScriptHex, network) : null,
    registrationHeight: Number.isSafeInteger(payout?.registrationHeight) ? Number(payout?.registrationHeight) : null,
    changedAtHeight: Number.isSafeInteger(payout?.changedAtHeight) ? Number(payout?.changedAtHeight) : null,
    statusHeight: Number((raw as { height: unknown }).height),
  };
}
