import { codedError } from './node-transaction-shared';

export const UNSTAKE_CLI_ERRORS = ['USAGE', 'STAKE_TXID_INVALID', 'NODE_SIGN_KEY_PERMISSIONS',
  'NODE_SIGN_KEY_INVALID'] as const;

export function normalizeUnstakeSignature(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(normalized)) {
    throw codedError('UNSTAKE_SIGNATURE_INVALID', 'signature must be 128 hexadecimal characters');
  }
  return normalized;
}

export function unstakeCliErrorCode(value: string): typeof UNSTAKE_CLI_ERRORS[number] | null {
  const code = value.trim();
  return UNSTAKE_CLI_ERRORS.includes(code as typeof UNSTAKE_CLI_ERRORS[number])
    ? code as typeof UNSTAKE_CLI_ERRORS[number]
    : null;
}

export async function verifyUnstakeSignature(stakeTxid: string, value: string, nodeSignPk: string): Promise<string> {
  const signature = normalizeUnstakeSignature(value);
  const { verifyNodeUnstake } = await import('zerosats-validator/wallet-browser');
  if (!await verifyNodeUnstake(stakeTxid, signature, nodeSignPk)) {
    throw codedError('UNSTAKE_SIGNATURE_INVALID', 'signature does not match this stake');
  }
  return signature;
}
