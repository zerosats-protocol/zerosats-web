import type { Translator } from '../pages/page-types';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { CopyTextButton } from './CopyTextButton';

interface CopyableSensitiveIdentifierProps {
  value: string;
  t: Translator;
  // Opens the value's public page (for example a block explorer) in a new tab.
  href?: string | null;
  copyFailedKey?: string;
}

export function CopyableSensitiveIdentifier(props: CopyableSensitiveIdentifierProps) {
  const { value, t, href, copyFailedKey = 'wallet.addressCopyFailed' } = props;
  return <span class="sensitive-identifier-control">
    {href
      ? <a class="sensitive-identifier-link" href={href} target="_blank" rel="noopener noreferrer">
        <code class="sensitive-identifier" title={value} aria-label={value}>
          {formatSensitiveIdentifier(value)}
        </code>
      </a>
      : <code class="sensitive-identifier" title={value} aria-label={value}>
        {formatSensitiveIdentifier(value)}
      </code>}
    <CopyTextButton value={value} t={t} copyFailedKey={copyFailedKey} />
  </span>;
}
