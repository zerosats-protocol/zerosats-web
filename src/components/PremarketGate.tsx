import { marketParameters } from '../node/network-params';
import { getMarketOpeningProgress } from '../node/phase';
import type { NodeSnapshot } from '../node/snapshot-types';
import type { Translator } from '../pages/page-types';
import { formatApproximateWait } from '../mint/format-approximate-wait';
import { LineTailText } from './LineTailText';

export function PremarketGate(props: {
  snapshot: NodeSnapshot;
  t: Translator;
  locale: string;
}) {
  const gate = getMarketOpeningProgress(props.snapshot);
  const remainingFallbackBlocks = Math.max(0, gate.fallbackHeight - props.snapshot.height);
  const openingGateText = `${props.t('stage.openingGate', {
    staked: props.snapshot.stakedNodeCount.toLocaleString(props.locale),
    nodes: gate.nodeThreshold,
    elapsed: gate.elapsedWarmupBlocks,
    warmup: marketParameters().marketWarmupBlocks,
  })} ${gate.fallbackActive
    ? props.t('stage.fallbackActive')
    : props.t('stage.fallbackPending', {
      fallbackHeight: gate.fallbackHeight.toLocaleString(props.locale),
      blocks: remainingFallbackBlocks.toLocaleString(props.locale),
      time: formatApproximateWait(remainingFallbackBlocks, props.t),
    })}`;

  return <p class="phase-notice">
    <LineTailText text={openingGateText} locale={props.locale} />
  </p>;
}
