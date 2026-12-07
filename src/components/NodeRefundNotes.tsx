import type { ApiBalance } from '../api/types';
import { formatWalletBalance } from '../pages/wallet-balance-display';
import type { Translator } from '../pages/page-types';

// Nodes mode: how far the wallet's refund notes are proven in the note tree (see src/wallet/refund-verification.ts),
// and whether the other nodes confirmed the note tree root the balance was scanned to (node-wallet-balance.ts).
export function NodeRefundNotes({ balance, locale, t }: { balance: ApiBalance | null; locale: string; t: Translator }) {
  if (!balance) return null;
  return <>
    {balance.refundDisputed && <p class="inline-result" role="alert">{t('wallet.refundDisputed')}</p>}
    {!!(balance.pendingRefundAtomic ?? balance.pendingRefundZsat) && <p class="inline-result" role="status">
      {t('wallet.refundPendingVerification', {
        amount: formatWalletBalance(balance.pendingRefundZsat ?? 0n, balance.pendingRefundAtomic, locale),
      })}
    </p>}
    {!!(balance.singleNodeRefundAtomic ?? balance.singleNodeRefundZsat) && <p class="inline-result" role="status">
      {t('wallet.refundSingleNode', {
        amount: formatWalletBalance(balance.singleNodeRefundZsat ?? 0n, balance.singleNodeRefundAtomic, locale),
      })}
    </p>}
    {balance.scanRootUnchecked && <p class="inline-result" role="status">{t('wallet.balanceOneNode')}</p>}
  </>;
}
