import type { Translator } from '../pages/page-types';
import { getDigestWarnings } from 'zerosats-validator/consensus/browser';
import type { DigestConsensusRecord } from '../api/types';

export function getDigestWarningCodes(
  record: DigestConsensusRecord | null,
  _currentBitcoinHeight?: number,
): string[] {
  if (record === null || record.height === undefined) return [];
  // Digest warnings are evaluated against the height recorded in the digest, not the later chain tip.
  return getDigestWarnings(record, record.height);
}

export function formatDigestWarning(warning: string, t: Translator): string {
  const message = warning === 'LOCAL_STATE_ROOT_MISMATCH'
    ? t('market.divergenceWarning')
    : t('market.unknownDigestWarning');
  return `${message} (${warning})`;
}

export function DigestWarnings({ warnings, t }: { warnings: string[]; t: Translator }) {
  return <>
    {warnings.map((warning) => <p class="market-disabled-note" role="alert" key={warning}>
      {formatDigestWarning(warning, t)}
    </p>)}
  </>;
}
