import type { Translator } from './page-types';
import { TermExplanation } from '../components/TermExplanation';
import type { Locale } from '../i18n';

export function MarketGlossary(props: { locale: Locale; t: Translator }) {
  return <p class="term-help">
    <TermExplanation term="lot" locale={props.locale} t={props.t} />{' '}
    <TermExplanation term="anchor" locale={props.locale} t={props.t} />{' '}
    <TermExplanation term="priceTick" locale={props.locale} t={props.t} />{' '}
    <TermExplanation term="burn" locale={props.locale} t={props.t} />{' '}
    <TermExplanation term="timeoutEvaluation" locale={props.locale} t={props.t} />
  </p>;
}
