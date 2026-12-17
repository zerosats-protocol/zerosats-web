import type { MintShortfall } from '../api/types';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import type { Translator } from '../pages/page-types';

const REASONS = new Set(['SELF', 'PAYOUT_OUTPUT_MISMATCH']);

// A confirmed MINT whose referral was not established in the chain: what it bought, how much less that is than was
// confirmed, and why. The bitcoin paid to the referrer's address stays there.
export function MintReferralShortfall({ shortfall, locale, t }: { shortfall: MintShortfall; locale: string;
  t: Translator }) {
  const reason = shortfall.reason !== null && REASONS.has(shortfall.reason) ? shortfall.reason : 'OTHER';
  const missing = BigInt(shortfall.expectedAtomic) - BigInt(shortfall.allocatedAtomic);
  return <span class="inline-result" role="alert">
    {t('mint.shortfall', { received: formatAtomicZsat(shortfall.allocatedAtomic, undefined, locale),
      missing: formatAtomicZsat(missing.toString(), undefined, locale) })} {t(`mint.shortfallReason.${reason}`)}
  </span>;
}
