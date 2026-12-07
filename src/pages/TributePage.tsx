import { useEffect, useState } from 'preact/hooks';
import type { PageProps } from './page-types';
import { documentLoaders } from './docs-loaders';

// The prior-art chapter (documentation chapter 10) on its own page, in the documentation's article style.
export function TributePage({ locale, t }: Pick<PageProps, 'locale' | 't'>) {
  const [documentHtml, setDocumentHtml] = useState('');
  const [documentError, setDocumentError] = useState(false);

  useEffect(() => {
    let active = true;
    setDocumentHtml('');
    setDocumentError(false);
    void documentLoaders[locale]['prior-art']()
      .then((documentModule) => {
        if (active) setDocumentHtml(documentModule.default.html);
      })
      .catch((_error: unknown) => {
        if (active) setDocumentError(true);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  return <section class={`docs-page tribute-page locale-${locale}`}>
    <div class="docs-layout">
      <main class="docs-main">
        {documentError && <p class="docs-load-error" role="alert">{t('docs.loadError')}</p>}
        {!documentHtml && !documentError && <p class="docs-loading">{t('docs.loading')}</p>}
        {documentHtml && <div class="docs-article" lang={locale} dangerouslySetInnerHTML={{ __html: documentHtml }} />}
      </main>
    </div>
  </section>;
}
