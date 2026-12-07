// Where a reveal's payment comes from. splitCarrierFunding picks one wallet output for the payload carrier; any
// others fund the reveal. A wallet with a single output has none left, so the validator pays the reveal from the
// commit's change instead (revealFromCommitChange, validator 4ef1da154 and 3ae3943c2). This is the one place that
// decides it.
export function revealPaidFromCommitChange(funding: readonly unknown[]): boolean {
  return funding.length === 0;
}

// The builder options of an operation whose reveal needs no proof-bound change (LIST, BUY).
export function commitChangeOption(funding: readonly unknown[]): { revealFromCommitChange?: true } {
  return revealPaidFromCommitChange(funding) ? { revealFromCommitChange: true } : {};
}

// A wallet's other outputs may be too small to pay the operation (a large carrier output and a dust output left
// over). Then the validator's builder reports INSUFFICIENT_FUNDS; the operation is tried once more from the carrier
// alone, paying the reveal from the commit's change. When that also fails its shortfall is the one reported, since it
// is the wallet's whole balance that is short.
export async function withCommitChangeFallback<Output, Result>(
  funding: readonly Output[],
  run: (separateFunding: readonly Output[]) => Promise<Result>,
): Promise<Result> {
  try {
    return await run(funding);
  } catch (error) {
    if (funding.length === 0 || (error as { code?: string }).code !== 'INSUFFICIENT_FUNDS') throw error;
    return await run([]);
  }
}
