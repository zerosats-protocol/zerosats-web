import {
  regtestRequest,
  subscribeRegtest,
  type RegtestMarketSnapshot,
  type RegtestStatus,
} from './regtest-client';

export function subscribeToRegtest(
  subscriber: (status: RegtestStatus | null) => void,
): () => void {
  return subscribeRegtest(subscriber);
}

export function requestRegtestStatus(): Promise<RegtestStatus> {
  return regtestRequest('status');
}

export function requestRegtestConnect(): Promise<RegtestStatus> {
  return regtestRequest('connect', {});
}

// The browser transaction modules (builders, provers, proof files) load on first use, so none of them is part of the
// app's entry bundle.
type Loaded<M> = () => Promise<M>;
function lazy<M, K extends keyof M>(load: Loaded<M>, name: K) {
  type Fn = M[K] extends (...args: infer A) => infer R ? (...args: A) => R : never;
  return (async (...args: unknown[]) => ((await load())[name] as (...a: unknown[]) => unknown)(...args)) as unknown as (
    ...args: Parameters<Fn>
  ) => Promise<Awaited<ReturnType<Fn>>>;
}

const loadMint = () => import('./regtest-browser-mint');
export const buildRegtestMint = lazy(loadMint, 'buildRegtestMint');
export const finalizeRegtestMint = lazy(loadMint, 'finalizeRegtestMint');
const loadClaim = () => import('./regtest-browser-claim');
export const buildRegtestClaim = lazy(loadClaim, 'buildRegtestClaim');
export const finalizeRegtestClaim = lazy(loadClaim, 'finalizeRegtestClaim');
const loadTransfer = () => import('./regtest-browser-transfer');
export const buildRegtestTransfer = lazy(loadTransfer, 'buildRegtestTransfer');
export const finalizeRegtestTransfer = lazy(loadTransfer, 'finalizeRegtestTransfer');
const loadVoucher = () => import('./regtest-browser-voucher');
export const buildRegtestVoucherBuy = lazy(loadVoucher, 'buildRegtestVoucherBuy');
export const finalizeRegtestVoucherBuy = lazy(loadVoucher, 'finalizeRegtestVoucherBuy');
const loadStake = () => import('./regtest-browser-stake');
export const buildRegtestStake = lazy(loadStake, 'buildRegtestStake');
export const finalizeRegtestStake = lazy(loadStake, 'finalizeRegtestStake');
const loadReferrer = () => import('./regtest-browser-referrer');
export const buildRegtestPayoutChange = lazy(loadReferrer, 'buildRegtestPayoutChange');
export const finalizeRegtestPayoutChange = lazy(loadReferrer, 'finalizeRegtestPayoutChange');



const MINING_POLL_MILLISECONDS = 2_000;

// The dev server mines to the mint close in the background; poll its status until that job ends.
export async function requestRegtestMineToEnd(): Promise<RegtestStatus> {
  let status = await regtestRequest('mine-to-end');
  while (status.mining?.active) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, MINING_POLL_MILLISECONDS));
    status = await regtestRequest('status');
  }
  if (status.mining?.error) throw new Error(status.mining.error);
  return status;
}

export function requestRegtestMarket(): Promise<RegtestMarketSnapshot> {
  return regtestRequest('market');
}

export function requestRegtestFeeRate(): Promise<{
  feeRateSatPerVb: number;
  feeRateSource: 'regtest';
} | null> {
  return regtestRequest('fees');
}


