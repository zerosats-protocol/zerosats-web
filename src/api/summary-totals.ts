import type { TransactionOutput, TransactionSummary } from './types';

export function sumOutputAmount(summary: TransactionSummary, unit: TransactionOutput['unit']): bigint {
  return summary.outputs.reduce((total, output) => (
    total + (output.unit === unit ? output.amount : 0n)
  ), 0n);
}
