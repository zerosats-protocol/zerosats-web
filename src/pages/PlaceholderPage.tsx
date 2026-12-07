import { PageFrame } from '../components/PageFrame';
import type { PageProps } from './page-types';

export function PlaceholderPage({ locale, t, page }: PageProps & {
  page: 'market' | 'referral' | 'node';
}) {
  const label = page === 'market' ? 'market' : page;

  return <PageFrame
    locale={locale}
    t={t}
    eyebrow={`${t('placeholder.eyebrow')} / ${t(`nav.${label}`)}`}
    title={t(`placeholder.${page}Title`)}
    subtitle={t(`placeholder.${page}Body`)}
  >
    <section class="placeholder-panel">
      <span class="placeholder-orbit"><i /></span>
      <p>{t('common.comingSoon')}</p>
    </section>
  </PageFrame>;
}
