import { VOUCHERS_PER_MINT } from 'zerosats-validator/consensus/params';

export function pendingVoucherCountOf(entitlements: readonly Record<string, unknown>[]): bigint {
  return entitlements.reduce((total, entitlement) => {
    if (entitlement.credits !== undefined) return total + BigInt(String(entitlement.credits));
    if (entitlement.buyerPk !== undefined) return total + BigInt(VOUCHERS_PER_MINT);
    return total;
  }, 0n);
}
