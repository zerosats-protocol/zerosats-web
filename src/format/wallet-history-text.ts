// Display text of one wallet history entry, shared by the market History tab and the wallet panel.
import type { Translator } from '../pages/page-types';
import type { WalletHistoryEntry } from '../wallet/wallet-history';
import { formatAtomicZsat } from '../market/format-atomic-zsat';

export function historyKindText(entry: WalletHistoryEntry, t: Translator): string {
  return t(`history.kind.${entry.kind}`);
}

export function historyStatusText(entry: WalletHistoryEntry, t: Translator): string {
  return t(`history.status.${entry.status}`);
}

export function historyAmountText(entry: WalletHistoryEntry, locale: string): string {
  return formatAtomicZsat(entry.amountAtomic.toString(), undefined, locale);
}

// Block heights are identifiers, so they are shown without digit grouping.
export function historyBlockText(entry: WalletHistoryEntry, t: Translator): string {
  return entry.height === null ? t('history.unknown') : String(entry.height);
}

export function optionalCountText(value: bigint | number | undefined, locale: string, t: Translator): string {
  return value === undefined ? t('history.unknown') : value.toLocaleString(locale);
}
