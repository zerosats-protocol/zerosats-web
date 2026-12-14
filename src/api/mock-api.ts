import type { NetworkStage, NodeSnapshot } from '../node/snapshot-types';
import {
  VOUCHERS_PER_MINT,
} from 'zerosats-validator/consensus/params';
import {
  creditDemoBalance,
  getClaimLedger,
  resetDemoLedger,
  replaceDemoLedger,
  spendDemoBalance,
} from '../wallet/claim-ledger';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import type {
  ApiBalance,
  ApiClaimRecord,
  ApiRecentTransaction,
  TransactionKind,
  TransactionState,
  TransactionSummary,
  ZsatApi,
} from './types';
import { MockMarketStore } from './mock-market';
import { makeMockDigestConsensusRecord, makeMockNetworkStatus } from './mock-network-status';
import { makeMockNodeDirectory } from './mock-node-directory';
import { mockSnapshots } from './mock-snapshots';
import { getMockReferrerPayoutStatus } from './mock-referrer-payout';
import { IS_DEMO_BUILD } from '../build-mode';
import { getVoucherBuyCount } from '../wallet/voucher-buy';
import { checkMockTransactionSummary } from './mock-transaction-checks';
import { sumOutputAmount } from './summary-totals';

let currentStage: NetworkStage = 'mint';
let currentHeight = mockSnapshots[currentStage].height;
let voucherCount = 0n;
let activeMockWallet = 'wallet-1';
let mockDivergenceActive = false;
const walletLedgers = new Map<string, ReturnType<typeof getClaimLedger>>();
const walletVouchers = new Map<string, bigint>();
const recentTransactions: ApiRecentTransaction[] = [];
export const mockMarketStore = new MockMarketStore();
let demoRaceMode: 'random' | 'disabled' | 'forced' = 'random';
async function seedDemoExampleListings(): Promise<void> {
  if (!IS_DEMO_BUILD) return;
  const demoModule = await import('./mock-market-demo');
  demoModule.seedDemoExampleListings(mockMarketStore, mockSnapshots.market);
}

const demoSeedPromise = seedDemoExampleListings();

// Resolves once the demo example listings are in the store; clearing them earlier would let them arrive afterwards.
export function demoExamplesSeeded(): Promise<void> {
  return demoSeedPromise;
}
async function hasDemoExampleLot(lotIds: readonly string[]): Promise<boolean> {
  if (!IS_DEMO_BUILD) return false;
  const demoModule = await import('./mock-market-demo');
  return demoModule.hasDemoExampleLot(lotIds);
}

function getSnapshotValue(): NodeSnapshot {
  return { ...mockSnapshots[currentStage], height: currentHeight };
}

export function getMockSnapshot(): NodeSnapshot {
  return getSnapshotValue();
}

// Demo control: the active mock wallet's privacy voucher count.
export function setDemoVoucherCount(count: bigint): void {
  if (count >= 0n) voucherCount = count;
}

export function switchMockWallet(walletId: string): void {
  walletLedgers.set(activeMockWallet, getClaimLedger());
  walletVouchers.set(activeMockWallet, voucherCount);
  activeMockWallet = walletId;
  mockMarketStore.setActiveWallet(walletId);
  replaceDemoLedger(walletLedgers.get(walletId) ?? {
    pending: 0n,
    available: 0n,
    records: [],
  });
  voucherCount = walletVouchers.get(walletId) ?? 0n;
}

export function getActiveMockWallet(): string {
  return activeMockWallet;
}

async function *runTransaction(
  kind: TransactionKind,
  summary: TransactionSummary,
): AsyncGenerator<TransactionState> {
  const voucherDebitCount = summary.voucherDebitCount ?? 0n;
  const voucherTransferCount = summary.voucherTransferCount ?? 0n;
  const transferAmountAtomic = sumOutputAmount(summary, 'ZSAT');
  const availableZsat = getClaimLedger().available;
  const marketErrorCode = mockMarketStore.validate(kind, summary, availableZsat);
  const checkFailure = checkMockTransactionSummary({
    kind,
    summary,
    voucherBalance: voucherCount,
    availableZsat,
    stage: currentStage,
    marketErrorCode,
  });
  if (checkFailure) {
    yield {
      status: 'failed',
      reason: checkFailure,
    };
    return;
  }
  const txid = `mock-${kind}-${Date.now().toString(16)}`;
  yield { status: 'signed', txid };
  await delayBetweenStages();
  yield { status: 'mempool', txid };
  await delayBetweenStages();
  if (kind === 'buy') {
    const lotIds = summary.marketLotIds ?? [];
    const hasExampleLot = IS_DEMO_BUILD
      ? await hasDemoExampleLot(lotIds)
      : false;
    const shouldRace = IS_DEMO_BUILD && import.meta.env.MODE !== 'test' && (demoRaceMode === 'forced'
      || (hasExampleLot && demoRaceMode === 'random' && Math.random() < 0.1));
    if (shouldRace) mockMarketStore.confirm('buy', {
      kind: 'buy',
      outputs: [],
      networkFeeSats: 0n,
      burnSats: 0n,
      marketLotIds: lotIds,
    }, currentHeight);
    if (!mockMarketStore.areLotsOpen(lotIds)) {
      yield {
        status: 'failed',
        reason: { code: 'MOCK_LOT_TAKEN', messageKey: 'market.lotBatchUnavailable' },
      };
      return;
    }
  }
  if (kind === 'transfer') {
    if (!spendDemoBalance(transferAmountAtomic / ATOMIC_PER_ZSAT)) {
      yield {
        status: 'failed',
        reason: { code: 'MOCK_INSUFFICIENT_ZSAT', messageKey: 'transaction.insufficientZsat' },
      };
      return;
    }
  }
  if (kind === 'list') {
    const amountAtomic = summary.marketAmountAtomic ?? 0n;
    const amountZsat = amountAtomic / ATOMIC_PER_ZSAT;
    if (!spendDemoBalance(amountZsat)) {
      yield {
        status: 'failed',
        reason: {
          code: 'MOCK_INSUFFICIENT_ZSAT_FOR_LISTING',
          messageKey: 'market.insufficientListBalance',
        },
      };
      return;
    }
  }
  if (kind === 'buy') {
    const amountAtomic = mockMarketStore.getSelectedLotAmountAtomic(summary.marketLotIds ?? []);
    creditDemoBalance(amountAtomic / ATOMIC_PER_ZSAT);
  }
  if (kind === 'cancel') {
    const amountAtomic = mockMarketStore.getCancelableAmountAtomic(summary.marketCancelLots ?? []);
    creditDemoBalance(amountAtomic / ATOMIC_PER_ZSAT);
  }
  if (kind === 'transfer' || kind === 'list') voucherCount -= voucherDebitCount;
  if (kind === 'voucher-transfer') {
    voucherCount -= voucherTransferCount + voucherDebitCount;
  }
  currentHeight += 1;
  if (kind === 'mint') {
    voucherCount += BigInt(VOUCHERS_PER_MINT);
  }
  if (kind === 'voucher-buy') {
    voucherCount += getVoucherBuyCount(summary);
  }
  mockMarketStore.confirm(kind, summary, currentHeight);
  recentTransactions.unshift({
    id: txid,
    kind,
    status: 'confirmed',
    height: currentHeight,
  });
  recentTransactions.length = Math.min(recentTransactions.length, 10);
  yield { status: 'confirmed', txid, height: currentHeight };
}

function delayBetweenStages(): Promise<void> {
  const milliseconds = 1_000 + Math.floor(Math.random() * 2_001);
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export const mockApi: ZsatApi = {
  getReferrerPayoutStatus: getMockReferrerPayoutStatus,
  async getNetworkStatus() {
    const snapshot = getSnapshotValue();
    return makeMockNetworkStatus(
      snapshot,
      mockMarketStore.getStatusSummary(snapshot.height),
      makeMockDigestConsensusRecord(mockDivergenceActive, snapshot.height),
    );
  },
  // Example data: no rule upgrade has been proposed.
  async getUpgradeStatus() {
    return { proposals: { proposals: [], proposalCount: 0, listedCount: 0, comparedNodeCount: 1, agreeingNodeCount: 1,
      malformedNodeCount: 0, disagreement: false }, height: getSnapshotValue().height, guardianEndHeight: null };
  },
  async getNodeDirectory() { return makeMockNodeDirectory(getSnapshotValue(), mockDivergenceActive); },
  async getSnapshot() { return getSnapshotValue(); },
  async getBalance(): Promise<ApiBalance> {
    const ledger = getClaimLedger();
    return {
      availableZsat: ledger.available,
      pendingZsat: ledger.pending,
      voucherCount,
    };
  },
  async getPendingClaims() { return getClaimLedger().pending; },
  async getPendingClaimRecords(): Promise<ApiClaimRecord[]> {
    return getClaimLedger().records;
  },
  async getRecentTransactions(): Promise<ApiRecentTransaction[]> {
    return recentTransactions.map((transaction) => ({ ...transaction }));
  },
  async getVoucherCount(): Promise<bigint> { return voucherCount; },
  async getMarketLadder() {
    await demoSeedPromise;
    return { lots: mockMarketStore.getOpenLots(), capped: false };
  },
  async getMyListings() { return mockMarketStore.getListings(); },
  async getReferralData() { return getSnapshotValue().referral; },
  async getNodeData() { return getSnapshotValue().node; },
  async setStage(stage) {
    currentStage = stage;
    currentHeight = mockSnapshots[stage].height;
    return getSnapshotValue();
  },
  async advanceBlock() {
    currentHeight += 1;
    return getSnapshotValue();
  },
  async reset() {
    await demoSeedPromise;
    currentStage = 'mint';
    currentHeight = mockSnapshots.mint.height;
    mockDivergenceActive = false;
    resetDemoLedger();
    walletLedgers.clear();
    walletVouchers.clear();
    activeMockWallet = 'wallet-1';
    mockMarketStore.setActiveWallet(activeMockWallet);
    voucherCount = 0n;
    mockMarketStore.clear();
    demoRaceMode = 'random';
    await seedDemoExampleListings();
    recentTransactions.length = 0;
    return getSnapshotValue();
  },
  mint(summary) { return runTransaction('mint', summary); },
  claim(summary) { return runTransaction('claim', summary); },
  async *referrerRegistration() {
    yield { status: 'failed' as const, reason: { code: 'READ_ONLY', messageKey: 'errors.nodeReadOnly' } };
  },
  transfer(summary) { return runTransaction('transfer', summary); },
  transferVouchers(summary) { return runTransaction('voucher-transfer', summary); },
  buyVouchers(summary) { return runTransaction('voucher-buy', summary); },
  list(summary) { return runTransaction('list', summary); },
  buy(summary) { return runTransaction('buy', summary); },
  cancel(summary) { return runTransaction('cancel', summary); },
  stake(summary) { return runTransaction('stake', summary); },
  unstake(summary) { return runTransaction('unstake', summary); },
};

export function setMockDivergenceActive(active: boolean): void {
  mockDivergenceActive = active;
}

export function setMockDemoRaceMode(mode: 'random' | 'disabled' | 'forced'): void {
  demoRaceMode = mode;
}
