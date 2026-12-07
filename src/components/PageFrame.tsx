import type { ComponentChildren } from 'preact';
import type { Translator } from '../pages/page-types';
import { LineTailText } from './LineTailText';
import { isNodeDataSource } from '../api/node-data-source';

type PageFrameProps = {
  locale: string;
  eyebrow: ComponentChildren;
  title: string;
  subtitle: string;
  children: ComponentChildren;
  t: Translator;
  className?: string;
  // A line above the heading, such as the testnet notice.
  notice?: ComponentChildren;
};

export function PageFrame({ locale, eyebrow, title, subtitle, children, t, className = '', notice }: PageFrameProps) {
  return <section class={`page-frame ${className}`}>
    {notice}
    <div class="page-heading">
      <span class="eyebrow-muted">{eyebrow}</span>
      {!isNodeDataSource && <span class="eyebrow-muted page-example-label">
        {t('common.exampleData')}
      </span>}
      <h1>{title}</h1>
      {subtitle && <p><LineTailText text={subtitle} locale={locale} /></p>}
    </div>
    {children}
  </section>;
}
