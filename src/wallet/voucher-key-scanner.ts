import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { SpendKey } from './mint-spend-keys';
import { deduplicateSpendKeys } from './mint-spend-keys';
import { deriveVoucherSpendKeys } from './voucher-spend-keys';

type SettlementBrowser = typeof import('zerosats-validator/market-settlement-browser');
type ScanInput = Parameters<SettlementBrowser['scanNotesForViewKeys']>[0];

// A hit near the edge of the current window can expose another hit on the next scan.
export async function scanWithVoucherGap(
  scan: SettlementBrowser['scanNotesForViewKeys'],
  input: ScanInput,
  seedHex: string,
  network: ZsatNetwork,
  ownerPk: string,
  baseSpendKeys: readonly SpendKey[],
  initialVoucherKeys: SpendKey[],
  earlierNotes: readonly Record<string, unknown>[] = [],
) {
  let voucherKeys = initialVoucherKeys;
  let result = await scan(input);
  while (true) {
    const extendedKeys = await deriveVoucherSpendKeys(seedHex, network, ownerPk, [...earlierNotes, ...result.notes]);
    if (extendedKeys.length <= voucherKeys.length) return result;
    voucherKeys = extendedKeys;
    result = await scan({
      ...input,
      spendKeys: deduplicateSpendKeys([...baseSpendKeys, ...voucherKeys]),
    });
  }
}
