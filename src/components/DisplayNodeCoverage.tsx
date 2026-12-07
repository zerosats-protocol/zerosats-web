import type { Translator } from '../pages/page-types';

export interface DisplayNodeCount { compared: number; configured: number }

// The page's data came from a display check that compared fewer nodes than it asked (one was slow, offline or left
// out over its rule version): say so, next to the data (Fable review 2026-11-25, C3).
export function DisplayNodeCoverage({ nodes, t }: { nodes: DisplayNodeCount | null | undefined; t: Translator }) {
  if (!nodes || nodes.compared >= nodes.configured) return null;
  return <p class="demo-note" role="status">
    {t('statusPage.displayNodeCoverage', { compared: nodes.compared, configured: nodes.configured })}
  </p>;
}
