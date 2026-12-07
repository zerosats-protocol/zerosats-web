import type { Translator } from '../pages/page-types';

export type ProofAssetProgressProps = {
  circuitLabel: string;
  receivedBytes: number;
  expectedBytes: number;
  locale: string;
  t: Translator;
};

function formatBytes(bytes: number, locale: string): string {
  return Math.max(0, Math.floor(bytes)).toLocaleString(locale);
}

export function ProofAssetProgress({ circuitLabel, receivedBytes, expectedBytes, locale, t }: ProofAssetProgressProps) {
  const safeExpected = Math.max(0, expectedBytes);
  const safeReceived = Math.min(safeExpected, Math.max(0, receivedBytes));
  const percent = safeExpected === 0 ? 0 : Math.floor(safeReceived * 100 / safeExpected);
  const copy = t('proofAssets.loading', {
    circuit: circuitLabel,
    received: formatBytes(safeReceived, locale),
    expected: formatBytes(safeExpected, locale),
  });

  return <div class="proof-asset-progress" aria-live="polite">
    <span>{copy}</span>
    <progress max={100} value={percent} aria-label={copy} />
  </div>;
}
