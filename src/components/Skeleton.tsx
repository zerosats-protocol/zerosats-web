export function Skeleton({ width, height, label }: { width: string; height: string; label: string }) {
  return <span class="skeleton" style={{ width, height }} role="status" aria-label={label} />;
}
