import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';

const ZSAT_DECIMAL_PLACES = ATOMIC_PER_ZSAT.toString().length - 1;

export function formatAtomicZsat(valueAtomic: string, decimalPlaces?: number, locale?: string): string {
  const amountAtomic = BigInt(valueAtomic);
  if (decimalPlaces !== undefined) {
    if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > ZSAT_DECIMAL_PLACES) {
      throw new RangeError(`Decimal places must be between 0 and ${ZSAT_DECIMAL_PLACES}.`);
    }
    const roundingUnit = 10n ** BigInt(ZSAT_DECIMAL_PLACES - decimalPlaces);
    const roundedAtomic = (amountAtomic + roundingUnit / 2n) / roundingUnit;
    const displayedUnit = 10n ** BigInt(decimalPlaces);
    const wholeZsat = roundedAtomic / displayedUnit;
    if (decimalPlaces === 0) return wholeZsat.toLocaleString(locale);
    const fraction = (roundedAtomic % displayedUnit).toString().padStart(decimalPlaces, '0');
    return `${wholeZsat.toLocaleString(locale)}${getDecimalSeparator(locale)}${fraction}`;
  }

  const wholeZsat = amountAtomic / ATOMIC_PER_ZSAT;
  const fractionalAtomic = (amountAtomic % ATOMIC_PER_ZSAT)
    .toString()
    .padStart(ZSAT_DECIMAL_PLACES, '0')
    .replace(/0+$/, '');

  if (!fractionalAtomic) return wholeZsat.toLocaleString(locale);
  return `${wholeZsat.toLocaleString(locale)}${getDecimalSeparator(locale)}${fractionalAtomic}`;
}

function getDecimalSeparator(locale?: string): string {
  if (locale === undefined) return '.';
  return new Intl.NumberFormat(locale).formatToParts(1.1)
    .find((part) => part.type === 'decimal')?.value ?? '.';
}

export function parseZsatAmount(value: string): bigint | null {
  const normalizedValue = value.trim();
  if (!/^[0-9]+$/.test(normalizedValue)) return null;
  const amountZsat = BigInt(normalizedValue);
  return amountZsat > 0n ? amountZsat : null;
}
