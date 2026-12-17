import { PageFrame } from '../components/PageFrame';
import type { PageProps } from './page-types';

export type PhaseTwoPageName = 'market' | 'transfer' | 'vouchers' | 'claim' | 'node';

const NAME_KEYS: Record<PhaseTwoPageName, string> = {
  market: 'nav.market',
  transfer: 'nav.transfer',
  vouchers: 'wallet.voucherBuyTitle',
  claim: 'claim.eyebrow',
  node: 'nav.node',
};

// Shown in place of a page whose transactions wait for phase two of the launch.
export function PhaseTwoClosedPage({ locale, t, snapshot, page, onNavigate }: PageProps & { page: PhaseTwoPageName }) {
  const height = snapshot.launchPhase?.phaseTwoOpeningHeight ?? null;
  return <PageFrame locale={locale} t={t} eyebrow={t(NAME_KEYS[page])} title={t('launchPhase.closed')}
    subtitle={t('launchPhase.body')}>
    <section class="placeholder-panel">
      <span class="placeholder-orbit"><i /></span>
      <p>{height === null ? t('launchPhase.heightUnset')
        : t('launchPhase.heightSet', { height: height.toLocaleString(locale) })}</p>
      <button class="button button-quiet" type="button" onClick={() => onNavigate('mint')}>{t('home.ctaMint')}</button>
    </section>
  </PageFrame>;
}
