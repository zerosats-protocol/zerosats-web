import { atomicZsat } from '../market/atomic-zsat';
import type { NetworkStage } from '../node/snapshot-types';
import type { TransactionState, TransactionSummary, ZsatApi } from './types';
import { getRegtestStatus } from '../wallet/regtest-client';
import { isNodeDataSource } from './node-data-source';
import { loadSiteModule } from './node-client-errors';
import { loadMarketLots } from './market-lots-loaders';

async function readNodeWalletBalance() {
  const module = await import('./node-wallet-balance');
  return module.readNodeWalletBalance();
}
import { getNodeSnapshot } from './node-backed-reads';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';

export type {
  ZsatApi,
  TransactionState,
  TransactionSummary,
  TransactionKind,
  MintReferralOutcome,
  ApiBalance,
  ApiListing,
  ApiMarketLadder,
  ApiMarketLot,
  ApiNetworkStatus,
} from './types';

type MockTransactionMethod = 'mint' | 'claim' | 'transfer' | 'transferVouchers' | 'buyVouchers'
  | 'list' | 'buy' | 'cancel' | 'stake' | 'unstake' | 'referrerRegistration';

async function getMockApi() {
  const module = await import('./mock-api');
  return module.mockApi;
}

async function *forwardTransaction(
  method: MockTransactionMethod,
  summary: TransactionSummary,
): AsyncGenerator<TransactionState> {
  if (isNodeDataSource) {
    // Loaded on first use: the builders and proving code stay out of the entry bundle.
    const { runNodeTransaction } = await import('../wallet/node-transactions');
    yield* runNodeTransaction(summary);
    return;
  }
  const api = await getMockApi();
  yield* api[method](summary);
}

export const activeApi: ZsatApi = {
  async getReferrerPayoutStatus(code) {
    if (isNodeDataSource) return 'unknown';
    if (getRegtestStatus()?.connected) return 'unknown';
    return (await getMockApi()).getReferrerPayoutStatus(code);
  },
  async getNetworkStatus() {
    if (!isNodeDataSource) return (await getMockApi()).getNetworkStatus();
    const { getNodeNetworkStatus } = await import('./node-network-status');
    return getNodeNetworkStatus();
  },
  async getUpgradeStatus() {
    if (!isNodeDataSource) return (await getMockApi()).getUpgradeStatus();
    // Loaded with the status page only, like the proposal checks it runs.
    const { getNodeUpgradeStatus } = await import('./node-upgrade-status');
    return getNodeUpgradeStatus();
  },
  async getNodeDirectory() {
    if (!isNodeDataSource) return (await getMockApi()).getNodeDirectory();
    // Loaded with the status page only: the probes are not part of the entry bundle.
    const { getNodeDirectory } = await import('./node-directory-source');
    return getNodeDirectory();
  },
  async getSnapshot() {
    return isNodeDataSource ? getNodeSnapshot() : (await getMockApi()).getSnapshot();
  },
  async getBalance() {
    if (!isNodeDataSource) return (await getMockApi()).getBalance();
    const balance = await readNodeWalletBalance();
    return {
      availableZsat: balance.availableAtomic / ATOMIC_PER_ZSAT,
      availableAtomic: balance.availableAtomic,
      pendingZsat: balance.pendingAtomic / ATOMIC_PER_ZSAT,
      pendingAtomic: balance.pendingAtomic,
      voucherCount: balance.voucherCount,
      pendingVoucherCount: balance.pendingVoucherCount,
      pendingRefundZsat: balance.pendingRefundAtomic / ATOMIC_PER_ZSAT,
      pendingRefundAtomic: balance.pendingRefundAtomic,
      singleNodeRefundZsat: balance.singleNodeRefundAtomic / ATOMIC_PER_ZSAT,
      singleNodeRefundAtomic: balance.singleNodeRefundAtomic,
      refundDisputed: balance.refundDisputed,
      unrecognizedCommitmentCount: balance.unrecognizedCommitmentCount,
      scanRootUnchecked: balance.scanRootUnchecked === true,
    };
  },
  async getPendingClaims() {
    if (!isNodeDataSource) return (await getMockApi()).getPendingClaims();
    return (await readNodeWalletBalance()).pendingAtomic / ATOMIC_PER_ZSAT;
  },
  async getPendingClaimRecords() {
    if (!isNodeDataSource) return (await getMockApi()).getPendingClaimRecords();
    const { claimOwnerId } = await import('../wallet/claim-batches');
    return (await readNodeWalletBalance()).pendingEntitlements.map((entry) => {
      const amountAtomic = atomicZsat(BigInt(String(entry.allocatedAtomic ?? entry.valueAtomic ?? '0')));
      return { id: String(entry.entitlementIds[0]), amountAtomic, ownerId: claimOwnerId(entry) };
    });
  },
  async getRecentTransactions() {
    if (isNodeDataSource) return [];
    return (await getMockApi()).getRecentTransactions();
  },
  async getVoucherCount() {
    if (!isNodeDataSource) return (await getMockApi()).getVoucherCount();
    return (await readNodeWalletBalance()).voucherCount;
  },
  async getMarketLadder() {
    // Loaded on first use: the ladder reads stay out of the first page load (entry budget, CTO 2026-11-30).
    if (!isNodeDataSource) return (await getMockApi()).getMarketLadder();
    return (await loadSiteModule(loadMarketLots)).getNodeMarketLotsForDisplay();
  },
  async getMyListings() {
    if (isNodeDataSource) return (await import('./node-my-listings')).getNodeMyListings();
    return (await getMockApi()).getMyListings();
  },
  async getReferralData() {
    if (isNodeDataSource) return getNodeSnapshot().then((snapshot) => snapshot.referral);
    return (await getMockApi()).getReferralData();
  },
  async getNodeData() {
    if (isNodeDataSource) return getNodeSnapshot().then((snapshot) => snapshot.node);
    return (await getMockApi()).getNodeData();
  },
  async setStage(stage: NetworkStage) {
    if (isNodeDataSource) return getNodeSnapshot();
    return (await getMockApi()).setStage(stage);
  },
  async advanceBlock() {
    if (isNodeDataSource) return getNodeSnapshot();
    return (await getMockApi()).advanceBlock();
  },
  async reset() {
    if (isNodeDataSource) return getNodeSnapshot();
    return (await getMockApi()).reset();
  },
  mint(summary) { return forwardTransaction('mint', summary); },
  claim(summary) { return forwardTransaction('claim', summary); },
  referrerRegistration(summary) { return forwardTransaction('referrerRegistration', summary); },
  transfer(summary) { return forwardTransaction('transfer', summary); },
  transferVouchers(summary) { return forwardTransaction('transferVouchers', summary); },
  buyVouchers(summary) { return forwardTransaction('buyVouchers', summary); },
  list(summary) { return forwardTransaction('list', summary); },
  buy(summary) { return forwardTransaction('buy', summary); },
  cancel(summary) { return forwardTransaction('cancel', summary); },
  stake(summary) { return forwardTransaction('stake', summary); },
  unstake(summary) { return forwardTransaction('unstake', summary); },
};
