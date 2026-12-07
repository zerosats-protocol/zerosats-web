import { useEffect, useRef, useState } from 'preact/hooks';

export const NODE_ORBIT_DESIGN = {
  viewBox: '0 0 520 520',
  center: { x: 260, y: 260 },
  outerRing: { radius: 236, color: 'var(--orbit-outer)', strokeWidth: 1 },
  grayArc: {
    path: 'M118.58 401.42A200 200 0 0 1 401.42 118.58',
    color: 'var(--orbit-gray)',
    strokeWidth: 14,
    dashArray: '22 14',
    linecap: 'butt',
  },
  orangeArc: {
    path: 'M401.42 118.58A200 200 0 0 1 118.58 401.42',
    color: 'var(--orbit-orange)',
    strokeWidth: 14,
  },
  slash: {
    path: 'M127 393L393 127',
    color: 'var(--logo-slash)',
    strokeWidth: 14,
  },
  nodes: {
    radius: 236,
    standardDotRadius: 3,
    denseDotRadius: 2,
    denseThreshold: 60,
    color: 'var(--orbit-node)',
    firstColor: 'var(--orbit-orange)',
  },
} as const;

const NODE_LIMIT = 1_000;
export const NODE_ORBIT_BLOCK_FLASH_DURATION_MS = 600;

export function shouldFlashForHeight(previousHeight: number | null, height: number): boolean {
  return previousHeight !== null && height > previousHeight;
}

export function nodeOrbitClass(flash: boolean): string {
  return flash ? 'node-orbit block-flash' : 'node-orbit';
}

export function getNodeOrbitDotCount(nodeCount: number): number {
  if (!Number.isInteger(nodeCount) || nodeCount < 0) {
    throw new RangeError('Node count must be a non-negative integer.');
  }
  return Math.min(nodeCount, NODE_LIMIT);
}

export function getNodeOrbitDotRadius(nodeCount: number): number {
  return nodeCount > NODE_ORBIT_DESIGN.nodes.denseThreshold
    ? NODE_ORBIT_DESIGN.nodes.denseDotRadius
    : NODE_ORBIT_DESIGN.nodes.standardDotRadius;
}

export function getNodeOrbitDotColor(index: number): string {
  return index === 0
    ? NODE_ORBIT_DESIGN.nodes.firstColor
    : NODE_ORBIT_DESIGN.nodes.color;
}

interface NodeOrbitProps {
  height: number;
  observerNodeCount: number | null;
  // null when the staked count is not known yet (the nodes wait for the mint start): it is left out, not shown as 0.
  stakedNodeCount: number | null;
  blockLabel: string;
  blockWord: string;
  observerLabel: string;
  stakedLabel: string;
  locale: string;
}

// The block height, the observer count (when known) and the staked count (when known): an unknown count is left out,
// never shown as 0.
export function nodeOrbitLabels(props: NodeOrbitProps): { accessible: string; caption: string } {
  const height = props.height.toLocaleString(props.locale);
  const observers = props.observerNodeCount === null ? ''
    : ` · ${props.observerNodeCount.toLocaleString(props.locale)} ${props.observerLabel}`;
  const staked = props.stakedNodeCount === null ? ''
    : ` · ${props.stakedNodeCount.toLocaleString(props.locale)} ${props.stakedLabel}`;
  return { accessible: `${props.blockLabel} ${height}${observers}${staked}`,
    caption: `${props.blockWord} ${height}${observers}${staked}` };
}

export function NodeOrbit(props: NodeOrbitProps) {
  const dotCount = getNodeOrbitDotCount((props.observerNodeCount ?? 0) + (props.stakedNodeCount ?? 0));
  const [flash, setFlash] = useState(false);
  const previousHeight = useRef<number | null>(null);

  useEffect(() => {
    const heightChanged = shouldFlashForHeight(previousHeight.current, props.height);
    previousHeight.current = props.height;
    if (!heightChanged) return;
    setFlash(true);
    const timeout = window.setTimeout(() => setFlash(false), NODE_ORBIT_BLOCK_FLASH_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [props.height]);

  const labels = nodeOrbitLabels(props);

  return <figure
    class={nodeOrbitClass(flash)}
    aria-label={labels.accessible}
    onPointerMove={(event) => {
      if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const horizontal = (event.clientX - bounds.left) / bounds.width - .5;
      const vertical = (event.clientY - bounds.top) / bounds.height - .5;
      event.currentTarget.style.setProperty('--orbit-tilt-x', `${horizontal * 7}deg`);
      event.currentTarget.style.setProperty('--orbit-tilt-y', `${vertical * -7}deg`);
    }}
    onPointerLeave={(event) => {
      event.currentTarget.style.removeProperty('--orbit-tilt-x');
      event.currentTarget.style.removeProperty('--orbit-tilt-y');
    }}
  >
    <svg class="node-orbit-art" viewBox={NODE_ORBIT_DESIGN.viewBox} role="img" aria-hidden="true">
      <defs>
        <radialGradient id="node-orbit-aura">
          <stop offset="0%" stop-color="var(--orbit-orange)" stop-opacity=".11" />
          <stop offset="50%" stop-color="var(--orbit-orange)" stop-opacity=".035" />
          <stop offset="100%" stop-color="var(--orbit-orange)" stop-opacity="0" />
        </radialGradient>
      </defs>
      <circle class="node-orbit-aura" cx="260" cy="260" r="214" fill="url(#node-orbit-aura)" />
      <g class="node-orbit-instruments">
        <circle cx="260" cy="260" r="154" />
        <circle cx="260" cy="260" r="178" />
        <circle cx="260" cy="260" r="218" />
        <path d="M260 30V78M260 442V490M30 260H78M442 260H490" />
      </g>
      <circle
        class={`node-orbit-pulse${flash ? ' is-flashing' : ''}`}
        cx="260"
        cy="260"
        r="214"
      />
      <circle
        class="node-orbit-outer"
        cx={NODE_ORBIT_DESIGN.center.x}
        cy={NODE_ORBIT_DESIGN.center.y}
        r={NODE_ORBIT_DESIGN.outerRing.radius}
        stroke={NODE_ORBIT_DESIGN.outerRing.color}
        stroke-width={NODE_ORBIT_DESIGN.outerRing.strokeWidth}
      />
      <path
        class="node-orbit-track"
        d={NODE_ORBIT_DESIGN.grayArc.path}
        stroke={NODE_ORBIT_DESIGN.grayArc.color}
        stroke-width={NODE_ORBIT_DESIGN.grayArc.strokeWidth}
        stroke-dasharray={NODE_ORBIT_DESIGN.grayArc.dashArray}
        stroke-linecap={NODE_ORBIT_DESIGN.grayArc.linecap}
      />
      <path
        class="node-orbit-orange"
        d={NODE_ORBIT_DESIGN.orangeArc.path}
        stroke={NODE_ORBIT_DESIGN.orangeArc.color}
        stroke-width={NODE_ORBIT_DESIGN.orangeArc.strokeWidth}
      />
      <path
        class="node-orbit-tracer"
        d={NODE_ORBIT_DESIGN.orangeArc.path}
        stroke="#FFD18B"
        stroke-width="3"
        stroke-dasharray="28 610"
        stroke-linecap="round"
      />
      <circle class="node-orbit-core" cx="260" cy="260" r="5" />
      <path
        class={`node-orbit-slash${flash ? ' is-flashing' : ''}`}
        d={NODE_ORBIT_DESIGN.slash.path}
        stroke={NODE_ORBIT_DESIGN.slash.color}
        stroke-width={NODE_ORBIT_DESIGN.slash.strokeWidth}
        style={{ animationDuration: `${NODE_ORBIT_BLOCK_FLASH_DURATION_MS}ms` }}
      />
      <path
        class="node-orbit-slash-sheen"
        d={NODE_ORBIT_DESIGN.slash.path}
        stroke="#FFF8EF"
        stroke-width="3"
        stroke-dasharray="24 380"
        stroke-linecap="round"
      />
      <g class="node-orbit-rotor">
        <g class="node-orbit-dots">
          {Array.from({ length: dotCount }, (_, index) => {
            const angle = (index / dotCount) * Math.PI * 2 - Math.PI / 2;
            const cx = NODE_ORBIT_DESIGN.center.x
              + Math.cos(angle) * NODE_ORBIT_DESIGN.nodes.radius;
            const cy = NODE_ORBIT_DESIGN.center.y
              + Math.sin(angle) * NODE_ORBIT_DESIGN.nodes.radius;
            return <circle
              key={index}
              cx={cx}
              cy={cy}
              r={getNodeOrbitDotRadius(dotCount)}
              fill={getNodeOrbitDotColor(index)}
            />;
          })}
        </g>
      </g>
    </svg>
    <figcaption>{labels.caption}</figcaption>
  </figure>;
}
