import { loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';
import { parseWithBigInt } from '../api/bigint-json';

export type RegtestStatus = {
  connected: boolean;
  address: string | null;
  secondAddress: string | null;
  height: number;
  mintStartHeight: number | null;
  mintEndHeight: number | null;
  mintEnded: boolean;
  pending: number;
  available: number;
  ownerId?: string;
  claimPayloadHash?: string;
  mint?: { txid: string; height: number; shares: number; maxShares: number } | null;
  claim?: { txid: string; height: number; acceptedByReplay: boolean; stateRoot: string; commitment: string } | null;
  mining?: { targetHeight: number; active: boolean; error: string | null } | null;
  vouchersBought?: number;
};

type RegtestLot = {
  lotIndex: number;
  valueAtomic: string;
  priceSats: string;
  unitPriceSats: number;
  status: string;
  spendingTxid: string | null;
};

type RegtestListing = {
  id: string;
  height: number | null;
  txIndex: number | null;
  lots: RegtestLot[];
};

export type RegtestMarketSnapshot = {
  available: boolean;
  reason?: string;
  height?: number;
  marketOpenedAtHeight?: number | null;
  marketOpen?: boolean;
  validNodeCount?: number | null;
  marketCandidateSinceHeight?: number | null;
  currentPrice?: number | null;
  nextEvaluationHeight?: number;
  timeoutPriceDropHeight?: number | null;
  priceDownTicksRemaining?: number;
  nextPriceDownAllowedHeight?: number;
  openLotAtomicByPrice?: Record<string, string>;
  burnBpsAtPrice?: Record<string, number>;
  listings?: RegtestListing[];
  stateRoot?: string | null;
  referralDemo?: {
    stateRoot: string;
    referrerMintTxid: string;
    registrationClaimTxid: string;
    referrerBuyTxid: string;
    referrerPayoutSats: string;
  };
};

let regtestSeedHex = '';
let regtestMintKeyIndex = '0';
let statusValue: RegtestStatus | null = null;
const subscribers = new Set<(status: RegtestStatus | null) => void>();

// The browser wallet's balances replace the dev server's (regtest-wallet-state.ts registers this when the wallet
// code first loads), so this entry-bundle module does not carry the wallet code.
let statusOverlay: ((status: RegtestStatus) => RegtestStatus) | null = null;

export function setRegtestStatusOverlay(overlay: (status: RegtestStatus) => RegtestStatus): void {
  statusOverlay = overlay;
}

function publish(nextStatus: RegtestStatus | null): void {
  statusValue = nextStatus && (statusOverlay ? statusOverlay(nextStatus) : nextStatus);
  subscribers.forEach((subscriber) => subscriber(statusValue));
}

export function subscribeRegtest(subscriber: (status: RegtestStatus | null) => void) {
  subscribers.add(subscriber);
  subscriber(statusValue);
  return () => subscribers.delete(subscriber);
}

// The /api/regtest routes exist only on the development server (regtest-plugin applies to `vite serve`).
// import.meta.env.DEV is false in every production build, so the bundler drops the request code below and the
// route with it; the status store above stays, empty, for the pages that subscribe to it.
const DEVELOPMENT_ONLY = 'The regtest wallet is available only on the development server.';

// Resolved against the page location, so the same code also runs from the smoke harness that sets one.
export function regtestApiUrl(path: string): string {
  if (!import.meta.env.DEV) throw new Error(DEVELOPMENT_ONLY);
  return new URL(`/api/regtest/${path}`, globalThis.location?.href).href;
}

function isConnectionReset(error: unknown): boolean {
  return error instanceof TypeError && (error as { cause?: { code?: string } }).cause?.code === 'ECONNRESET';
}

export async function regtestRequest<T = RegtestStatus>(path: string, body?: unknown): Promise<T> {
  if (!import.meta.env.DEV) throw new Error(DEVELOPMENT_ONLY);
  const readOnly = ['status', 'market', 'fees', 'wallet-context', 'node'].includes(path);
  const send = () => fetch(regtestApiUrl(path), {
    method: readOnly ? 'GET' : 'POST',
    headers: readOnly ? undefined : { 'content-type': 'application/json' },
    body: readOnly ? undefined : JSON.stringify(body ?? {}),
  });
  // A reused keep-alive connection the server closed at the same moment fails without reaching it; a GET is safe to
  // send again once. A POST is not retried: it may have been applied.
  const response = await send().catch((error: unknown) => {
    if (readOnly && isConnectionReset(error)) return send();
    throw error;
  });
  const result = parseWithBigInt(await response.text()) as Record<string, any>;
  if (!response.ok) {
    throw new Error(result.error ?? `Regtest request failed (${response.status})`);
  }

  if (path === 'connect') {
    const signature = result.derivationSignature as string;
    const { seedHexFromSignature } = await import('zerosats-validator/market-key-derivation-browser');
    regtestMintKeyIndex = String(result.buyerKeyIndex);
    regtestSeedHex = await seedHexFromSignature(signature);
  }

  const draftOnly = ['sign', 'wallet-context', 'node', 'small-funding', 'payout-script', 'address-script']
    .includes(path);
  if (path !== 'market' && path !== 'fees' && !draftOnly) {
    publish(result as RegtestStatus);
    // Callers get the status with the browser wallet's balances, the same object subscribers see.
    return statusValue as T;
  }
  return result as T;
}

// The regtest wallet's seed, derived in this browser from the connect signature; it never goes back to the server.
export function getRegtestSeedHex(): string {
  if (!regtestSeedHex) throw new Error('connect the regtest wallet first');
  return regtestSeedHex;
}

export async function compareRegtestMintBuyerPk(onChainBuyerPk: string) {
  if (!regtestSeedHex) return null;
  const [deriveMintOneTimeKeyFromSeed, { compareMintBuyerPk }] = await Promise.all([
    loadDeriveMintOneTimeKeyFromSeed(),
    import('zerosats-validator/consensus/browser'),
  ]);
  const derivedMintKey = await deriveMintOneTimeKeyFromSeed({
    seedHex: regtestSeedHex,
    keyIndex: regtestMintKeyIndex,
  });
  return compareMintBuyerPk(derivedMintKey.buyerPk, onChainBuyerPk);
}

// After the browser wallet changed, show the new balances without another server round trip.
export function republishRegtestStatus(): RegtestStatus | null {
  publish(statusValue);
  return statusValue;
}

export function getRegtestStatus() {
  return statusValue;
}
