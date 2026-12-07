export function accountBalanceText(
  amount: bigint | null,
  visible: boolean,
  locale: string,
  unit: string,
): string {
  if (!visible) return '••••••';
  if (amount === null) return '—';
  return unit ? `${amount.toLocaleString(locale)} ${unit}` : amount.toLocaleString(locale);
}
