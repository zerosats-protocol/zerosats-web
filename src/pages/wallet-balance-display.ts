import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { formatSats } from '../market/format-sats';

export function formatWalletBalance(
  balanceZsat: bigint,
  availableAtomic: bigint | undefined,
  locale: string,
): string {
  if (availableAtomic !== undefined) {
    return formatAtomicZsat(availableAtomic.toString(), undefined, locale);
  }
  return formatSats(balanceZsat, locale);
}
