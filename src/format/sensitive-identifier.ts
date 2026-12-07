export function formatSensitiveIdentifier(value: string): string {
  if (value.length <= 16 || /\s/.test(value)) return value;
  // STANDARD E6: show the first and last eight characters, with the full value in title/ARIA.
  return `${value.slice(0, 8)}…${value.slice(-8)}`;
}
