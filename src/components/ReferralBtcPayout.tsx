import { explorerAddressUrl } from '../format/explorer-tx-url';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { ACTIVE_NETWORK } from '../node/network';
import type { Translator } from '../pages/page-types';
import { CopyTextButton } from './CopyTextButton';

// "btc-10pct": each MINT referral is paid to the referrer's payout address inside the minter's own transaction. The
// page shows no totals of its own (the nodes' per-MINT referral fields are not cross-checked, twenty-fourth review
// L-4): the address and its public explorer page, where every payment can be checked on chain (CTO, 2026-12-07).
export function ReferralBtcPayout({ payoutAddress, t }: { payoutAddress: string | null; t: Translator }) {
  const explorer = payoutAddress ? explorerAddressUrl(payoutAddress, ACTIVE_NETWORK) : null;
  return <div class="referral-btc-payout">
    {payoutAddress && <div class="referral-row">
      <span>{t('referral.btcPayoutAddress')}</span>
      <span class="referral-code-value">
        <code title={payoutAddress}>{formatSensitiveIdentifier(payoutAddress)}</code>
        <CopyTextButton value={payoutAddress} t={t} />
        {explorer && <a href={explorer} target="_blank" rel="noopener noreferrer">{t('referral.btcExplorerLink')}</a>}
      </span>
    </div>}
    <p class="form-note">{t('referral.btcPaidInMint')}</p>
  </div>;
}
