import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { getUsedVoucherKeyIndexes } from './view-key-indexes';
import type { SpendKey } from './mint-spend-keys';
import { loadDeriveVoucherBuyOneTimeKeyFromSeed } from './settlement-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';

export async function deriveVoucherSpendKeys(
  seedHex: string,
  network: ZsatNetwork,
  ownerPk: string,
  scannedNotes: readonly Record<string, unknown>[] = [],
): Promise<SpendKey[]> {
  return (await scanVoucherKeys(seedHex, network, ownerPk, scannedNotes)).keys;
}

// Indexes already spent on a purchase: the local record plus every index a scanned note proves was used. After a
// restore on a new browser the local record is empty, and reusing index 0 would link the next purchase to the first.
// A purchase still unconfirmed on another device is not visible here.
export async function usedVoucherKeyIndexesFromScan(
  seedHex: string,
  network: ZsatNetwork,
  ownerPk: string,
  scannedNotes: readonly Record<string, unknown>[],
): Promise<number[]> {
  const { usedIndexes } = await scanVoucherKeys(seedHex, network, ownerPk, scannedNotes);
  return usedIndexes;
}

async function scanVoucherKeys(
  seedHex: string,
  network: ZsatNetwork,
  ownerPk: string,
  scannedNotes: readonly Record<string, unknown>[],
): Promise<{ keys: SpendKey[]; usedIndexes: number[] }> {
  const { VOUCHER_KEY_SCAN_GAP_LIMIT } = await loadWalletBrowser();
  const deriveVoucherBuyOneTimeKeyFromSeed = await loadDeriveVoucherBuyOneTimeKeyFromSeed();
  const recordedIndexes = await getUsedVoucherKeyIndexes(network, { ownerPk });
  let endIndex = Math.max(-1, ...recordedIndexes) + VOUCHER_KEY_SCAN_GAP_LIMIT + 1;
  const scannedOwners = new Set(scannedNotes.map((note) => note.ownerPk).filter((owner): owner is string =>
    typeof owner === 'string'));
  const keys: SpendKey[] = [];
  const usedIndexes = new Set(recordedIndexes);
  for (let keyIndex = 0; keyIndex < endIndex; keyIndex += 1) {
    const key = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex });
    keys.push({ ownerPk: key.buyerPk, spendSecret: key.buyerSpendSecret });
    if (scannedOwners.has(key.buyerPk)) {
      endIndex = Math.max(endIndex, keyIndex + VOUCHER_KEY_SCAN_GAP_LIMIT + 1);
      usedIndexes.add(keyIndex);
    }
  }
  return { keys, usedIndexes: [...usedIndexes].sort((left, right) => left - right) };
}
