// The spend key of a scanned note, derived from the seed: the wallet identity, a one-time BUY or CLAIM key by the
// note's public spendKeyIndex, a bought voucher's one-time key, or a seed refund identity (refund-identities.ts: the
// notes a CANCEL gives back and an UNSTAKE releases).
// Only the way to a key (its kind and index, no secret) is remembered, in memory and per wallet; the secret is derived
// again for each spend and never stored, logged or put into an error (AGENTS.md §7).
import { ACTIVE_NETWORK } from '../node/network';
import type { DerivedWallet } from './key-derivation';
import { refundIdentities, refundSpendSecret } from './refund-identities';
import type { ScannedNote } from './scan-cursor';
import { loadDeriveBuyerOneTimeKeyFromSeed, loadDeriveVoucherBuyOneTimeKeyFromSeed } from './settlement-browser-loader';
import { getUsedViewKeyIndexes } from './view-key-indexes';
import { deriveVoucherSpendKeys } from './voucher-spend-keys';

export type SpendKeyRef =
  | { kind: 'identity' }
  | { kind: 'buyer'; keyIndex: string }
  | { kind: 'voucher'; keyIndex: number }
  | { kind: 'refund'; keyIndex: number };

type KeyWallet = Pick<DerivedWallet, 'seed' | 'ownerPk' | 'spendSecret' | 'viewPk'>;

// ownerPk -> how its key is derived, for the wallet whose identity is `wallet`.
let knownRefs: { wallet: string; refs: Map<string, SpendKeyRef> } | null = null;

function refsFor(wallet: KeyWallet): Map<string, SpendKeyRef> {
  if (knownRefs?.wallet !== wallet.ownerPk) knownRefs = { wallet: wallet.ownerPk, refs: new Map() };
  return knownRefs.refs;
}

export async function spendSecretFor(ref: SpendKeyRef, wallet: KeyWallet): Promise<string> {
  if (ref.kind === 'identity') return wallet.spendSecret;
  if (ref.kind === 'buyer') {
    const deriveBuyerKey = await loadDeriveBuyerOneTimeKeyFromSeed();
    return (await deriveBuyerKey({ seedHex: wallet.seed, keyIndex: ref.keyIndex })).buyerSpendSecret;
  }
  if (ref.kind === 'voucher') {
    const deriveVoucherKey = await loadDeriveVoucherBuyOneTimeKeyFromSeed();
    return (await deriveVoucherKey({ seedHex: wallet.seed, keyIndex: ref.keyIndex })).buyerSpendSecret;
  }
  return refundSpendSecret(wallet, ref.keyIndex);
}

// The refund identities of the wallet by public key, over the range its recorded view key indexes give.
async function refundIndexByOwner(wallet: KeyWallet): Promise<Map<string, number>> {
  const used = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: wallet.ownerPk });
  return new Map((await refundIdentities(wallet, used)).map(({ keyIndex, ownerPk }) => [ownerPk, keyIndex]));
}

// Finds the keys of several notes of one wallet (one scan, or one spend), deriving the voucher keys and the refund
// identities once. An owner none of them derives is remembered too, with the note's spendKeyIndex the lookup also
// tried, for this lookup only: a later scan, with more used indexes, may find it (Fable review 2026-11-28, L4).
export function createSpendKeyLookup(wallet: KeyWallet, scanNotes: readonly ScannedNote[]) {
  let voucherKeys: ReturnType<typeof deriveVoucherSpendKeys> | null = null;
  let refundIndexes: Promise<Map<string, number>> | null = null;
  const missing = new Set<string>();
  async function lookUp(note: ScannedNote, ownerPk: string): Promise<SpendKeyRef | null> {
    const buyerIndex = note.spendKeyIndex;
    if (typeof buyerIndex === 'string' && /^(0|[1-9][0-9]*)$/.test(buyerIndex)) {
      const deriveBuyerKey = await loadDeriveBuyerOneTimeKeyFromSeed();
      const key = await deriveBuyerKey({ seedHex: wallet.seed, keyIndex: buyerIndex });
      if (String(key.buyerPk) === ownerPk) return { kind: 'buyer', keyIndex: buyerIndex };
    }
    voucherKeys ??= deriveVoucherSpendKeys(wallet.seed, ACTIVE_NETWORK, wallet.ownerPk, scanNotes);
    const voucherIndex = (await voucherKeys).findIndex((key) => key.ownerPk === ownerPk);
    if (voucherIndex >= 0) return { kind: 'voucher', keyIndex: voucherIndex };
    refundIndexes ??= refundIndexByOwner(wallet);
    const refundIndex = (await refundIndexes).get(ownerPk);
    return refundIndex === undefined ? null : { kind: 'refund', keyIndex: refundIndex };
  }
  return {
    // How this wallet derives the key of `note`, or null when none of its keys owns it (such a note is not
    // available: summarizeScan and every spend leave it out). A note already resolved is answered from memory.
    async find(note: ScannedNote): Promise<SpendKeyRef | null> {
      const ownerPk = note.ownerPk;
      if (typeof ownerPk !== 'string') return null;
      if (ownerPk === wallet.ownerPk) return { kind: 'identity' };
      const refs = refsFor(wallet);
      const known = refs.get(ownerPk);
      if (known) return known;
      const missKey = `${ownerPk}:${String(note.spendKeyIndex ?? '')}`;
      if (missing.has(missKey)) return null;
      const found = await lookUp(note, ownerPk);
      if (found) refs.set(ownerPk, found);
      else missing.add(missKey);
      return found;
    },
  };
}
