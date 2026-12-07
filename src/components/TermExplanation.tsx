import glossaryData from '../i18n/glossary.json';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { navigateToRoute, routeHref, routeMode } from '../routing';
import { GLOSSARY_SECTION_ID } from '../docs/glossary-anchor';

export type GlossaryTerm =
  | 'note'
  | 'anchor'
  | 'burn'
  | 'timeoutEvaluation'
  | 'satPerVb'
  | 'lot'
  | 'priceTick'
  | 'privacyVoucher'
  | 'replay'
  | 'mempool';

export interface GlossaryDefinition {
  label: Partial<Record<'en' | 'zh-CN', string>>;
  description: Partial<Record<'en' | 'zh-CN', string>>;
}

export const glossaryDefinitions = glossaryData.definitions as Record<
  GlossaryTerm,
  GlossaryDefinition
>;

export function TermExplanation({ term, locale, t }: {
  term: GlossaryTerm;
  locale: Locale;
  t: Translator;
}) {
  const definition = glossaryDefinitions[term];
  const description = definition.description[locale as 'en' | 'zh-CN']
    ?? definition.description.en
    ?? '';
  const referenceHref = routeHref(`/${locale}/docs/reference`);
  const label = definition.label[locale as 'en' | 'zh-CN'] ?? definition.label.en ?? term;
  const glossaryHref = routeMode === 'hash' ? referenceHref : `${referenceHref}#${GLOSSARY_SECTION_ID}`;

  return <span class="term-explanation">
    <strong>{label}</strong>{' '}{description}{' '}
    <a
      href={glossaryHref}
      aria-label={`${t('docs.glossaryTitle')}: ${label}`}
      onClick={(event) => {
        event.preventDefault();
        navigateToRoute(`/${locale}/docs/reference`, false, GLOSSARY_SECTION_ID);
      }}
    >{t('glossary.learnMore')}</a>
  </span>;
}
