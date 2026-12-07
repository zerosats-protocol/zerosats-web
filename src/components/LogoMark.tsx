export const LOGO_MARK = {
  viewBox: '0 0 28 28',
  paths: [
    {
      d: 'M5.515 22.485A12 12 0 0 1 22.485 5.515',
      strokeWidth: 2.6,
      dashArray: '1 2',
      linecap: undefined,
      iconStroke: '#4A4E4C',
      pageStroke: '#4A4E4C',
    },
    {
      d: 'M22.485 5.515A12 12 0 0 1 5.515 22.485',
      strokeWidth: 2,
      dashArray: undefined,
      linecap: 'round',
      iconStroke: '#F7931A',
      pageStroke: '#F7931A',
    },
    {
      d: 'M6 22L22 6',
      strokeWidth: 2,
      dashArray: undefined,
      linecap: 'round',
      iconStroke: '#E4E4E0',
      pageStroke: 'var(--logo-slash)',
    },
  ],
} as const;

export function LogoMark({ className = '', size = 28 }: { className?: string; size?: number }) {
  return <svg
    class={`logo-mark ${className}`.trim()}
    viewBox={LOGO_MARK.viewBox}
    width={size}
    height={size}
    aria-hidden="true"
    fill="none"
  >
    {LOGO_MARK.paths.map((path) => <path
      key={path.d}
      d={path.d}
      stroke={path.pageStroke}
      stroke-width={path.strokeWidth}
      stroke-linecap={path.linecap}
      stroke-dasharray={path.dashArray}
    />)}
  </svg>;
}
