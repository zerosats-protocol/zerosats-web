// Shared checks for node API answers: every failure is an INVALID_RESPONSE naming the field, never its value.
import { NodeApiError } from './node-client-errors';

const HASH_PATTERN = /^[0-9a-f]{64}$/;
export const DECIMAL_INTEGER_PATTERN = /^(0|[1-9][0-9]*)$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isSafeIntegerAtLeast(value: unknown, minimum = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
}

export function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throwInvalid(label, 'must be an object');
  return value;
}

export function requireHash(value: unknown, label: string): string {
  if (typeof value !== 'string' || !HASH_PATTERN.test(value)) {
    throwInvalid(label, 'must be a 32-byte lowercase hex value');
  }
  return value;
}

export function requireDecimal(value: unknown, label: string): string {
  if (typeof value !== 'string' || !DECIMAL_INTEGER_PATTERN.test(value)) {
    throwInvalid(label, 'must be a canonical decimal integer');
  }
  return value;
}

export function throwInvalid(field: string, message: string): never {
  throw new NodeApiError('INVALID_RESPONSE', `${field} ${message}`, undefined, field);
}

export function pick(record: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(fields.filter((field) => field in record).map((field) => [field, record[field]]));
}
