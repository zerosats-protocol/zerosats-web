import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type PublicStatusInput = {
  [key: string]: unknown;
  connected: boolean;
  address: string | null;
  secondAddress: string | null;
  height: number;
  mintStartHeight: number | null;
  mintEndHeight: number | null;
  pending: number;
  available: number;
  ownerId?: string | null;
  claimPayloadHash?: string | null;
};

// The referral example of the validator's M4 v26 regtest chain: the referrer's qualifying MINT, its registration-only
// CLAIM and a BUY that paid the referrer, with the chain's final state root.
export type ReferralDemo = {
  stateRoot: string;
  referrerMintTxid: string;
  registrationClaimTxid: string;
  referrerBuyTxid: string;
  referrerPayoutSats: string;
};

const TXID = /^[0-9a-f]{64}$/;

export async function readReferralDemo(fixtureDirectory: string): Promise<ReferralDemo> {
  const report = JSON.parse(await readFile(join(fixtureDirectory, 'mini-chain-report.json'), 'utf8'));
  const coverage = report.coverage;
  const registration = coverage?.referrerPayoutChange?.registrationOnly;
  const paidBuy = coverage?.referralPayoutBuy;
  if (!TXID.test(report.finalStateRoot)
    || !TXID.test(coverage?.referrerMint?.txid)
    || !TXID.test(registration?.txid) || registration.replayAccepted !== true
    || !TXID.test(paidBuy?.txid) || paidBuy.replayAccepted !== true
    || !/^[0-9]+$/.test(paidBuy.amountSats)) {
    throw new Error('validator referral fixture report is invalid');
  }
  return {
    stateRoot: report.finalStateRoot,
    referrerMintTxid: coverage.referrerMint.txid,
    registrationClaimTxid: registration.txid,
    referrerBuyTxid: paidBuy.txid,
    referrerPayoutSats: paidBuy.amountSats,
  };
}

export async function readReferralDemoOrNull(fixtureDirectory: string): Promise<ReferralDemo | null> {
  try {
    return await readReferralDemo(fixtureDirectory);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`Unable to load the validator referral example; regtest will continue without it: ${reason}`);
    return null;
  }
}

export function buildRegtestArgs(datadir: string, rpcPort: number): string[] {
  if (!datadir || !Number.isInteger(rpcPort) || rpcPort < 1024 || rpcPort > 65535) {
    throw new RangeError('invalid isolated regtest configuration');
  }
  return ['-regtest', `-datadir=${datadir}`, '-server=1', '-txindex=1', '-persistmempool=0', '-fallbackfee=0.0002',
    '-listen=0', '-connect=0', '-dnsseed=0', '-discover=0', '-rpcbind=127.0.0.1', '-rpcallowip=127.0.0.1',
      `-rpcport=${rpcPort}`];
}

export function isAllowedRegtestRequest({ remoteAddress, host, origin }: {
  remoteAddress?: string;
  host?: string;
  origin?: string | null;
}): boolean {
  const remote = String(remoteAddress ?? '').toLowerCase();
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return false;
  if (!host) return false;
  let hostUrl: URL;
  try { hostUrl = new URL(`http://${host}`); } catch { return false; }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostUrl.hostname)) return false;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.protocol !== 'http:' || originUrl.host !== hostUrl.host || !['127.0.0.1', 'localhost',
        '[::1]'].includes(originUrl.hostname)) return false;
    } catch { return false; }
  }
  return true;
}

export function toPublicRegtestStatus(input: PublicStatusInput) {
  return {
    connected: input.connected,
    address: input.address,
    secondAddress: input.secondAddress,
    height: input.height,
    mintStartHeight: input.mintStartHeight,
    mintEndHeight: input.mintEndHeight,
    mintEnded: input.mintEndHeight !== null && input.height >= input.mintEndHeight,
    pending: input.pending,
    available: input.available,
    ...(input.ownerId ? { ownerId: input.ownerId } : {}),
    ...(input.claimPayloadHash ? { claimPayloadHash: input.claimPayloadHash } : {}),
  };
}

export function toPublicMarketSnapshot(replay: any, gate?: { open: boolean; validNodeCount: number;
  openedAtHeight: number | null }, referralDemo?: ReferralDemo | null) {
  const view = replay?.marketPriceView;
  const state = replay?.state;
  if (!view || !state || !Number.isSafeInteger(view.height)) return { available: false, reason:
    'market replay view is unavailable' };
  const listingEvents = new Map<string, { height: number; txIndex: number }>((replay.events ?? [])
    .filter((event: any) => event.type === 'LIST' && event.accepted)
    .map((event: any) => [String(event.txid).toLowerCase(), { height: event.height, txIndex: event.txIndex }]));
  return {
    available: true,
    height: view.height,
    stateRoot: replay.stateRoot ?? null,
    ...(referralDemo ? { referralDemo } : {}),
    marketOpenedAtHeight: state.nodes?.marketOpenedAtHeight ?? null,
    validNodeCount: gate?.validNodeCount ?? null,
    marketOpen: gate?.open ?? state.nodes?.marketOpenedAtHeight != null,
    marketCandidateSinceHeight: state.nodes?.marketCandidateSinceHeight ?? null,
    currentPrice: view.currentPrice ?? null,
    nextEvaluationHeight: view.nextEvaluationHeight,
    timeoutPriceDropHeight: view.timeoutPriceDropHeight ?? null,
    priceDownTicksRemaining: view.priceDownTicksRemaining,
    nextPriceDownAllowedHeight: view.nextPriceDownAllowedHeight,
    openLotAtomicByPrice: view.openLotAtomicByPrice ?? {},
    burnBpsAtPrice: view.burnBpsAtPrice ?? {},
    listings: (state.listings ?? []).map((listing: any) => ({
      id: String(listing.id),
      height: listingEvents.get(String(listing.id).toLowerCase())?.height ?? null,
      txIndex: listingEvents.get(String(listing.id).toLowerCase())?.txIndex ?? null,
      lots: (listing.lots ?? []).map((lot: any) => ({
        lotIndex: lot.lotIndex,
        valueAtomic: String(lot.valueAtomic),
        priceSats: String(lot.priceSats),
        unitPriceSats: lot.unitPriceSats,
        status: String(lot.status),
        spendingTxid: lot.spendingTxid ?? null,
      })),
    })),
  };
}
