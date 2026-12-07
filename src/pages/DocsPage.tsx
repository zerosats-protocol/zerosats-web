import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../i18n';
import { routeHref, navigateToRoute, parseHashAnchor, routeMode } from '../routing';
import type { PageProps } from './page-types';
import { chapterIndex } from 'virtual:zerosats-docs/index';
import { TestnetNotice } from '../components/TestnetNotice';
import { documentLoaders, type DocumentId, type DocumentLocale } from './docs-loaders';

type DocsPageProps = PageProps & { documentId: string };
type SectionLink = { id: string; label: string; level: number };
const chapterIds = chapterIndex.en.map((chapter) => chapter.id);
const chapterNumbers = chapterIndex.en.map((chapter) => Number(chapter.number));

export function DocsPage({ locale, t, documentId }: DocsPageProps) {
  const [documentHtml, setDocumentHtml] = useState('');
  const [documentError, setDocumentError] = useState(false);
  const [metadata, setMetadata] = useState({ ruleVersion: '', updatedDate: '' });
  const [sections, setSections] = useState<SectionLink[]>([]);
  const [activeSection, setActiveSection] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerButtonRef = useRef<HTMLButtonElement>(null);

  const resolvedId: DocumentId = chapterIds.includes(documentId as DocumentId)
    ? documentId as DocumentId
    : 'abstract';
  const contentLocale: DocumentLocale = locale;
  // A chapter without content has no page: its address leads to the documentation's first page.
  const unknownChapter = documentId !== resolvedId;
  useEffect(() => {
    if (unknownChapter) navigateToRoute(`/${locale}/docs`, true);
  }, [unknownChapter, locale]);

  useEffect(() => {
    let active = true;
    setDocumentHtml('');
    setDocumentError(false);
    setSections([]);
    void documentLoaders[contentLocale][resolvedId]()
      .then((documentModule) => {
        if (!active) return;
        setMetadata({
          ruleVersion: documentModule.default.metadata.ruleVersion,
          updatedDate: documentModule.default.metadata.updatedDate,
        });
        setDocumentHtml(documentModule.default.html);
      })
      .catch((_error: unknown) => {
        if (active) setDocumentError(true);
      });
    return () => {
      active = false;
    };
  }, [contentLocale, resolvedId]);

  useEffect(() => {
    if (!documentHtml) return;
    const articleElement = document.querySelector('.docs-article article');
    if (!articleElement) return;
    // Numbered headings only: they carry the anchors (2.1 → #2-1). A heading without a number, such as the
    // signet-only "testing on signet" under 2.1, has nothing to link to.
    const articleHeadings = [...articleElement.querySelectorAll('h2[id], h3[id], h4[id]')];
    const nextSections = articleHeadings.map((heading) => ({
      id: heading.id,
      label: heading.firstChild?.textContent?.trim() ?? heading.textContent?.trim() ?? '',
      level: Number(heading.tagName.slice(1)),
    }));
    setSections(nextSections);
    setActiveSection(nextSections[0]?.id ?? '');
    const observer = new IntersectionObserver((entries) => {
      const visibleHeading = entries
        .filter((entry) => entry.isIntersecting)
        .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)[0];
      if (visibleHeading) setActiveSection((visibleHeading.target as HTMLElement).id);
    }, { rootMargin: '-18% 0px -70% 0px' });
    for (const heading of articleHeadings) observer.observe(heading);
    const anchor = routeMode === 'hash' ? parseHashAnchor(location.hash) : location.hash.slice(1);
    if (anchor) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView());
    return () => observer.disconnect();
  }, [documentHtml]);

  useEffect(() => {
    if (!drawerOpen) return;
    const focusableElements = drawerRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href]:not([aria-disabled="true"])',
    );
    focusableElements?.[0]?.focus();
  }, [drawerOpen]);

  const selectedIndex = chapterIds.indexOf(resolvedId);
  const previousId = chapterIds[selectedIndex - 1];
  const nextId = chapterIds[selectedIndex + 1];

  const navigateToChapter = (id: string) => {
    setDrawerOpen(false);
    navigateToRoute(`/${locale}/docs/${id}`);
  };

  const navigateToSection = (sectionId: string) => {
    const destination = `/${locale}/docs/${resolvedId}`;
    navigateToRoute(destination, false, sectionId);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    setActiveSection(sectionId);
  };

  const handleDrawerKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusableElements = [...(drawerRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href]:not([aria-disabled="true"])',
    ) ?? [])];
    const firstElement = focusableElements[0];
    const lastElement = focusableElements.at(-1);
    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement?.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement?.focus();
    }
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    requestAnimationFrame(() => drawerButtonRef.current?.focus());
  };

  const navigateGlossaryReference = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    const link = target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!link) return;
    const anchor = link.getAttribute('href')?.slice(1);
    if (!anchor) return;
    event.preventDefault();
    if (anchor.startsWith('9-') && resolvedId !== 'reference') {
      navigateToRoute(`/${locale}/docs/reference`, false, anchor);
      return;
    }
    navigateToSection(anchor);
  };

  return <section class={`docs-page locale-${contentLocale}`}>
    <TestnetNotice locale={locale} t={t} keepSeedPhraseWarning />
    <div class="docs-page-heading">
      <p class="docs-eyebrow">{t('docs.eyebrow')}</p>
      <p class="docs-version-line">
        {t('docs.documentVersion')} v0.1 <span aria-hidden="true">·</span>
        {' '}{t('docs.ruleVersion')} {metadata.ruleVersion || '—'} <span aria-hidden="true">·</span>
        {' '}{t('docs.lastUpdated')} {metadata.updatedDate || '—'}
      </p>
      <button
        ref={drawerButtonRef}
        type="button"
        class="docs-menu-button"
        aria-expanded={drawerOpen}
        aria-controls="docs-chapter-drawer"
        onClick={() => setDrawerOpen(true)}
      >{t('docs.openContents')}</button>
    </div>
    {drawerOpen && <div class="docs-drawer-backdrop" onClick={closeDrawer}>
      <div
        id="docs-chapter-drawer"
        class="docs-chapter-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('docs.chapterContents')}
        ref={drawerRef}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleDrawerKeyDown}
      >
        <button type="button" class="docs-drawer-close" onClick={closeDrawer}>{t('docs.closeContents')}</button>
        <ChapterNavigation locale={locale} t={t} currentId={resolvedId} onNavigate={navigateToChapter} />
      </div>
    </div>}
    <div class="docs-layout">
      <aside class="docs-chapter-list" aria-label={t('docs.chapterContents')}>
        <ChapterNavigation locale={locale} t={t} currentId={resolvedId} onNavigate={navigateToChapter} />
      </aside>
      <main class="docs-main">
        {documentError && <p class="docs-load-error" role="alert">{t('docs.loadError')}</p>}
        {!documentHtml && !documentError && <p class="docs-loading">{t('docs.loading')}</p>}
        {documentHtml && <div
          class="docs-article"
          lang={contentLocale}
          dangerouslySetInnerHTML={{ __html: documentHtml }}
          onClick={navigateGlossaryReference}
        />}
        <nav class="docs-chapter-pagination" aria-label={t('docs.chapterNavigation')}>
          {previousId
            ? <button
              type="button"
              aria-label={t('docs.previousChapterAccessible', {
                chapter: `${chapterNumbers[selectedIndex - 1]} ${chapterTitle(
                  locale,
                  t,
                  chapterNumbers[selectedIndex - 1],
                )}`,
              })}
              onClick={() => navigateToChapter(previousId)}
            >
              <span>{t('docs.previousChapter')}</span>
              <strong>{chapterTitle(locale, t, chapterNumbers[selectedIndex - 1])}</strong>
            </button>
            : <span />}
          {nextId
            ? <button
              type="button"
              aria-label={t('docs.nextChapterAccessible', {
                chapter: `${chapterNumbers[selectedIndex + 1]} ${chapterTitle(
                  locale,
                  t,
                  chapterNumbers[selectedIndex + 1],
                )}`,
              })}
              onClick={() => navigateToChapter(nextId)}
            >
              <span>{t('docs.nextChapter')}</span>
              <strong>{chapterTitle(locale, t, chapterNumbers[selectedIndex + 1])}</strong>
            </button>
            : <span />}
        </nav>
      </main>
      <aside class="docs-page-toc" aria-label={t('docs.pageContents')}>
        <p>{t('docs.pageContents')}</p>
        <nav>{sections.map((section) => <a
          key={section.id}
          href={`#${section.id}`}
          class={`docs-toc-link level-${section.level}${activeSection === section.id ? ' is-active' : ''}`}
          aria-current={activeSection === section.id ? 'location' : undefined}
          onClick={(event) => {
            event.preventDefault();
            navigateToSection(section.id);
          }}
        >{section.label}</a>)}</nav>
      </aside>
    </div>
  </section>;
}

function ChapterNavigation({ locale, t, currentId, onNavigate }: {
  locale: Locale;
  t: PageProps['t'];
  currentId: string;
  onNavigate: (id: string) => void;
}) {
  return <nav class="docs-chapter-nav">
    <p>{t('docs.chapterContents')}</p>
    {chapterIds.map((chapterId, index) => {
      const chapterNumber = chapterNumbers[index];
      const title = chapterTitle(locale, t, chapterNumber);
      return <div class="docs-chapter-item" key={chapterId}>
        <a
          href={routeHref(`/${locale}/docs/${chapterId}`)}
          aria-current={chapterId === currentId ? 'page' : undefined}
          onClick={(event) => {
            event.preventDefault();
            onNavigate(chapterId);
          }}
        ><span>{chapterNumber}</span>{title}</a>
      </div>;
    })}
  </nav>;
}

function chapterTitle(locale: Locale, t: PageProps['t'], number: number): string {
  const writtenChapter = chapterIndex[locale].find((chapter) => (
    Number(chapter.number) === number
  ));
  if (writtenChapter) return writtenChapter.title;
  return t(`docs.chapter${number}`);
}
