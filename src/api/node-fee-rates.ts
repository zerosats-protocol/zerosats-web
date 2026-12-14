// The nodes' fee rates (GET /fees), for the pages and for building transactions. What each node last said is kept for
// a minute, so the fee a page shows takes in a node too slow for that read, as the rate at signing will
// (fee-rate-agreement.ts): otherwise every confirmation would be refused as out of date.
import { highestFeeRate, type FeeRate } from '../fees/fee-rate-agreement';
import { BUILDER_FEE_TARGET, type NodeApiClient } from './node-client';

const KEPT_MS = 60_000;
const SLOW_NODE_GRACE_MS = 1_000;
const lastRates = new Map<string, { rate: FeeRate; readAtMs: number }>();

async function readFeeRate(node: NodeApiClient): Promise<FeeRate> {
  const rate = (await node.fees()).targets[BUILDER_FEE_TARGET];
  lastRates.set(node.url, { rate, readAtMs: Date.now() });
  return rate;
}

// Every node that answers; fails as the first node did when none does.
export async function readFeeRates(nodes: readonly NodeApiClient[]): Promise<FeeRate[]> {
  const answers = await Promise.allSettled(nodes.map(readFeeRate));
  const rates = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
  const failed = answers.find((answer) => answer.status === 'rejected');
  if (rates.length === 0 && failed) throw failed.reason;
  return rates;
}

// The rate a page works its fees out from: the highest of these nodes, waiting for the slower ones only briefly.
export async function displayFeeRate(nodes: readonly NodeApiClient[]): Promise<FeeRate> {
  const reads = nodes.map(readFeeRate);
  const all = Promise.allSettled(reads);
  const first = await Promise.any(reads).catch(async () => reads[0]);
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, SLOW_NODE_GRACE_MS))]);
  const kept = nodes.flatMap((node) => {
    const last = lastRates.get(node.url);
    return last && Date.now() - last.readAtMs < KEPT_MS ? [last.rate] : [];
  });
  return highestFeeRate([first, ...kept]);
}
