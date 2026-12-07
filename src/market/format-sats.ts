export function formatSats(amountSats: string | bigint, locale: string): string {
  return BigInt(amountSats).toLocaleString(locale);
}
