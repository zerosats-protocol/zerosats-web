export function getCirculatingAtomic(
  issuedAtomic: bigint,
  cumulativeBurnAtomic: bigint,
): bigint | null {
  if (cumulativeBurnAtomic > issuedAtomic) return null;
  return issuedAtomic - cumulativeBurnAtomic;
}
