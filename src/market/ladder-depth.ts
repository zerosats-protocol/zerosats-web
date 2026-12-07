// How full each price level's depth bar is drawn, in tenths (0 = no bar, 10 = the deepest level shown). Display only:
// the bar compares the available amounts of the visible price levels with each other.
export const LADDER_DEPTH_STEPS = 10;

export function ladderDepthSteps(
  tickRows: readonly number[],
  availableAtomicByPrice: Readonly<Record<string, string>>,
): Record<string, number> {
  const amounts = tickRows.map((tick) => {
    const value = availableAtomicByPrice[String(tick)];
    return value !== undefined && /^[0-9]+$/.test(value) ? BigInt(value) : 0n;
  });
  const deepest = amounts.reduce((largest, amount) => (amount > largest ? amount : largest), 0n);
  const steps: Record<string, number> = {};
  tickRows.forEach((tick, index) => {
    const amount = amounts[index];
    // Rounded up, so any level with something to buy shows at least one tenth.
    steps[String(tick)] = deepest === 0n || amount === 0n
      ? 0
      : Number((amount * BigInt(LADDER_DEPTH_STEPS) + deepest - 1n) / deepest);
  });
  return steps;
}
