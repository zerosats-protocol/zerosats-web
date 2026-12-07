import { codedError } from './node-transaction-shared';

export function normalizeNodePublicKey(value: string | undefined): string {
  if (typeof value !== 'string' || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw codedError('STAKE_NODE_PUBLIC_KEY_INVALID', 'enter a valid 32-byte x-only node public key');
  }
  return value.toLowerCase();
}

export function canStakeWithNodePublicKey(value: string): boolean {
  try {
    normalizeNodePublicKey(value);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'STAKE_NODE_PUBLIC_KEY_INVALID') return false;
    throw error;
  }
}
