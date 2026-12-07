// The wallet's seed refund identities: a CANCEL refund belongs to the one a LIST named (its sellerRefundPk), an
// UNSTAKE release to the one a STAKE named (its unstakeRefundPk). Refund and change keys share one index sequence, so
// the scan (node-wallet-scan.ts, passed to the validator's scanner) and every spend (note-spend-keys.ts) look at the
// same identities: index 1 up to MAX_REFUND_KEY_SCAN_RANGE past the highest view key index the wallet used.
// The used indexes come from this browser's record, which the scan extends with every index it finds a note under
// (view-key-scanner.ts), never from a field a node served: a CLAIM record passes any field through to the scanned
// note, and a huge viewKeyIndex there made the range exhaust the tab's memory (Fable review 2026-11-28, M1).
import { ACTIVE_NETWORK } from '../node/network';
import { loadDeriveSpendKeyIdentity } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';

export type RefundWallet = { seed: string; ownerPk: string; viewPk: string };

const MAX_KEY_INDEX = 0xffffffff;

export async function refundKeyIndexes(usedIndexes: readonly number[]): Promise<number[]> {
  const { MAX_REFUND_KEY_SCAN_RANGE } = await loadWalletBrowser();
  const valid = usedIndexes.filter((index) => Number.isSafeInteger(index) && index >= 1 && index <= MAX_KEY_INDEX);
  const last = Math.min(MAX_KEY_INDEX, Math.max(0, ...valid) + MAX_REFUND_KEY_SCAN_RANGE);
  return Array.from({ length: last }, (_, offset) => offset + 1);
}

// Derived again for each scan or spend; never stored, logged or put into an error (AGENTS.md §7).
export async function refundSpendSecret(wallet: RefundWallet, keyIndex: number): Promise<string> {
  const { deriveRefundSpendSecretFromSeed } = await import('zerosats-validator/market-key-derivation-browser');
  return (await deriveRefundSpendSecretFromSeed({ seedHex: wallet.seed, keyIndex })).refundSpendSecret;
}

// The public key of each identity, by index, for the wallet whose identity is `wallet`: Poseidon is the costly part.
let knownOwnerPks: { wallet: string; byIndex: Map<number, string> } | null = null;

async function refundOwnerPk(wallet: RefundWallet, keyIndex: number): Promise<string> {
  if (knownOwnerPks?.wallet !== wallet.ownerPk) knownOwnerPks = { wallet: wallet.ownerPk, byIndex: new Map() };
  // This wallet's table, taken before the awaits: a scan of another wallet may replace knownOwnerPks meanwhile, and
  // this key must not land in that wallet's table (CTO review 2026-11-28).
  const byIndex = knownOwnerPks.byIndex;
  const known = byIndex.get(keyIndex);
  if (known !== undefined) return known;
  const deriveIdentity = await loadDeriveSpendKeyIdentity();
  const spendSecret = await refundSpendSecret(wallet, keyIndex);
  // deriveSpendKeyIdentity computes ownerPk = Poseidon(spendSecret); the address it also builds is not used.
  const ownerPk = String((await deriveIdentity({ spendSecret, viewPk: wallet.viewPk, network: ACTIVE_NETWORK }))
    .ownerPk);
  byIndex.set(keyIndex, ownerPk);
  return ownerPk;
}

export async function refundIdentities(
  wallet: RefundWallet, usedIndexes: readonly number[],
): Promise<Array<{ keyIndex: number; ownerPk: string }>> {
  const identities: Array<{ keyIndex: number; ownerPk: string }> = [];
  for (const keyIndex of await refundKeyIndexes(usedIndexes)) {
    identities.push({ keyIndex, ownerPk: await refundOwnerPk(wallet, keyIndex) });
  }
  return identities;
}

// The identities with their spend secrets, for one scan: the validator's scanner recognizes a LIST or STAKE of an
// identity it was given and marks its refund or release spent with the secret. Kept in memory for that scan only.
export async function refundSpendKeys(
  wallet: RefundWallet, usedIndexes: readonly number[],
): Promise<Array<{ ownerPk: string; spendSecret: string }>> {
  const keys: Array<{ ownerPk: string; spendSecret: string }> = [];
  for (const { keyIndex, ownerPk } of await refundIdentities(wallet, usedIndexes)) {
    keys.push({ ownerPk, spendSecret: await refundSpendSecret(wallet, keyIndex) });
  }
  return keys;
}
