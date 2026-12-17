import { lazy, Suspense } from 'preact/compat';
import type { Locale } from '../i18n';
import { ACTIVE_NETWORK, type ZsatNetwork } from '../node/network';
import { hasMainnetRules } from '../node/network-kind';
import type { Translator } from '../pages/page-types';

// The home page is part of the first load (App renders it while the nodes wait for the mint start), so the line-tail
// layout loads on its own: the plain text shows at once and keeps its place, then the tail rule applies.
const LineTailText = lazy(() => import('./LineTailText').then((module) => ({ default: module.LineTailText })));

// Chinese and Japanese sentences follow each other without a space.
const NO_SPACE_BETWEEN_SENTENCES: readonly Locale[] = ['zh-CN', 'zh-TW', 'ja'];

// The line at the top of the documentation, the home page and the market: on a test network, that rules and numbers
// may still change and that no seed phrase belongs in the site. A mainnet build drops the testnet sentence; the
// documentation keeps the seed phrase warning there (keepSeedPhraseWarning), the other pages show nothing. The
// rehearsal has its own line on every page (RehearsalNotice) and does what mainnet does here.
export function TestnetNotice({ locale, t, network = ACTIVE_NETWORK, keepSeedPhraseWarning = false }: {
  locale: Locale;
  t: Translator;
  network?: ZsatNetwork;
  keepSeedPhraseWarning?: boolean;
}) {
  const testnet = !hasMainnetRules(network);
  if (!testnet && !keepSeedPhraseWarning) return null;
  const sentences = [...(testnet ? [t('docs.testnetNotice')] : []), t('docs.seedPhraseWarning')];
  const text = sentences.join(NO_SPACE_BETWEEN_SENTENCES.includes(locale) ? '' : ' ');
  return <p class="docs-testnet-notice" role="note">
    <Suspense fallback={text}><LineTailText text={text} locale={locale} /></Suspense>
  </p>;
}
