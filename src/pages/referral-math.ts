export function blocksUntilNextDigest(height: number, interval: number): number {
  const remainder = height % interval;
  return remainder === 0 ? interval : interval - remainder;
}
