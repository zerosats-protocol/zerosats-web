import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from './view-key-indexes';

interface ScanWallet {
  seedHex: string;
  ownerPk: string;
  spendSecret: string;
  viewSecretHex: string;
}

interface ViewKeyWindow {
  keys: Array<{ index: number; secretHex: string; ownerPk: string; spendSecret: string }>;
  changeViewKeyIndexes: number[];
}

// Identity key (index 0) plus every operational index up to the gap limit past the last one this browser knows.
// The validator exports no separate view-key gap; view keys use the MINT key gap (both 20 today).
async function viewKeysFor(
  wallet: ScanWallet, network: ZsatNetwork, gapLimit: number, alsoUsed: ReadonlySet<number>,
): Promise<ViewKeyWindow> {
  const { deriveOperationalViewSecretFromSeed } = await import('zerosats-validator/market-key-derivation-browser');
  const used = [...new Set([...await getUsedViewKeyIndexes(network, wallet), ...alsoUsed])];
  const lastIndex = Math.max(0, ...used) + gapLimit;
  const owner = { ownerPk: wallet.ownerPk, spendSecret: wallet.spendSecret };
  const keys = [{ index: 0, secretHex: wallet.viewSecretHex, ...owner }];
  for (let index = 1; index <= lastIndex; index += 1) {
    const secretHex = deriveOperationalViewSecretFromSeed({
      seedHex: wallet.seedHex,
      keyIndex: index,
      purpose: 'note scan',
    });
    keys.push({ index, secretHex, ...owner });
  }
  return { keys, changeViewKeyIndexes: used };
}

// Every change note uses the next view key index, and the indexes a wallet used are kept in this browser only. A
// wallet restored from its seed starts with none, so one scan of the first gap-limit keys misses the change of its
// twenty-first transaction onward. Each index a scan finds a note under is therefore recorded as used, and the same
// blocks are scanned again with the longer key list, until a scan finds no index this browser did not know.
export async function scanWithViewKeyGap<Result extends { notes: readonly object[] }>(
  wallet: ScanWallet,
  network: ZsatNetwork,
  gapLimit: number,
  scan: (window: ViewKeyWindow) => Promise<Result>,
): Promise<Result> {
  // Indexes recorded by this call. Kept here as well as in the browser's store: if the store cannot be written
  // (quota) a recorded index would never read back as known, and the loop would not end.
  const recorded = new Set<number>();
  while (true) {
    const window = await viewKeysFor(wallet, network, gapLimit, recorded);
    const result = await scan(window);
    const known = new Set(window.changeViewKeyIndexes);
    const lastScannedIndex = window.keys[window.keys.length - 1].index;
    const found = new Set<number>();
    for (const note of result.notes) {
      const index = (note as { viewKeyIndex?: unknown }).viewKeyIndex;
      // Only an index whose key this scan tried can have opened a note. A node can attach any number to a record
      // it serves (a CLAIM note's fields pass through the scanner), and a huge one would make every later scan
      // derive that many keys.
      if (typeof index === 'number' && Number.isSafeInteger(index) && index >= 1 && index <= lastScannedIndex
        && !known.has(index)) {
        found.add(index);
      }
    }
    if (found.size === 0) return result;
    for (const index of found) {
      recorded.add(index);
      await recordUsedViewKeyIndex(network, { ownerPk: wallet.ownerPk }, index);
    }
  }
}
