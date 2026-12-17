import type { AtomicZsat } from '../market/atomic-zsat';
import type { NetworkStage, NodeSnapshot } from '../node/snapshot-types';
import type { NodeDigestStatusView } from './node-client';
import type { NodeDirectory } from './node-directory';
import type { AgreedUpgradeProposals } from './upgrade-proposal-agreement';
import type { WalletBrowser } from '../wallet/wallet-browser-loader';
type PrivateRelayQuote = Awaited<ReturnType<WalletBrowser['requestRelayQuote']>>;
export type TransactionKind = 'mint' | 'claim' | 'transfer' | 'voucher-transfer' | 'voucher-buy'
  | 'list' | 'buy' | 'cancel' | 'stake' | 'unstake' | 'referrer-registration';
export type ReferrerPayoutStatus = 'registered' | 'unregistered' | 'unknown';

interface TransactionOutputBase {
  destination: string;
  destinationKind: 'address' | 'script' | 'label';
  displayDestination?: string;
  purpose: string;
}

export interface PlainTransactionOutput extends TransactionOutputBase {
  amount: bigint;
  unit?: 'sats' | 'vouchers';
}

// Every ZSAT output holds the atomic amount, the unit the confirmation formats.
export interface ZsatTransactionOutput extends TransactionOutputBase {
  amount: AtomicZsat;
  unit: 'ZSAT';
}

export type TransactionOutput = PlainTransactionOutput | ZsatTransactionOutput;

export interface TransactionSummary {
  kind: TransactionKind;
  outputs: TransactionOutput[];
  networkFeeSats: bigint | null;
  // The rate networkFeeSats was worked out from; signing at a much higher one is refused (fee-rate-agreement.ts).
  confirmedFeeRateSatPerVb?: number;
  burnSats: bigint;
  burnAtomic?: bigint;
  // MINT: the shares requested (nodes mode builds the transaction from it).
  mintShares?: number;
  mintReferralCode?: string;
  // MINT under "btc-10pct": the referral the builder found when it was not the one entered, as the user saw it in the
  // confirmation before confirming again (mint-referral-btc.ts).
  mintReferral?: MintReferralOutcome;
  // MINT under "btc-10pct": why the last attempt stopped over its referral before anything was sent (a message key).
  mintReferralStop?: string;
  // MINT under "btc-10pct": the user chose to pay the treasury in full and no referrer, bound or entered.
  mintWithoutReferral?: boolean;
  // CLAIM: the entitlement records of this batch (nodes mode), and their exact total, which the CLAIM must claim.
  claimRecordIds?: string[];
  claimAmountAtomic?: bigint;
  referrerPayoutAddress?: string;
  referrerRegistrationOwnerPk?: string;
  // Several referral identities registered in one signing step (the main one first).
  referrerRegistrationOwnerPks?: string[];
  stakePayoutAddress?: string;
  stakeNodePublicKey?: string;
  unstakeStakeTxid?: string;
  unstakeSignature?: string;
  // Nodes-mode TRANSFER builder inputs.
  transferRecipient?: string;
  transferAmountAtomic?: bigint;
  transferPrivacyMode?: 'full' | 'semi';
  transferVoucherDebit?: bigint;
  transferRelayQuote?: PrivateRelayQuote;
  // False when the status view could not show whether the relay node is deviant or outdated (signet only).
  transferRelayNodeChecked?: boolean;
  // When this page received the quote, plus the consensus quote TTL (M2).
  transferRelayExpiresAt?: number;
  // The voucher count the quoted notes were selected for, when not the default (the transfer selects the same notes).
  transferRelayCreditsNeeded?: number;
  transferRelayNodeUrl?: string;
  transferVoucherAvailable?: bigint;
  // Nodes-mode VOUCHER_BUY builder input.
  voucherBuyCount?: number;
  details?: Array<{ label: string; value: string }>;
  networkFeePayer?: 'node' | 'wallet';
  voucherDebitCount?: bigint;
  voucherTransferCount?: bigint;
  voucherTransferRecipient?: string;
  voucherTransferPrivacyMode?: 'full' | 'semi';
  voucherTransferRelayCreditsNeeded?: number;
  marketCancelLots?: Array<{ listingTxid: string; lotIndex: number }>;
  marketLotIds?: string[];
  // BUY: each selected lot's ZSAT, in the order of marketLotIds, so a lot taken before broadcast can be swapped for
  // one of the same size.
  marketLotValuesAtomic?: string[];
  marketPriceSatsPerZsat?: bigint;
  marketAmountAtomic?: bigint;
  // BUY: the lot prices before fees, in sats.
  marketGrossSats?: bigint;
  marketParts?: number;
  // LIST: each standard lot's ZSAT, smallest first (f3); marketAmountAtomic is their sum.
  marketLotsAtomic?: bigint[];
  // Nodes-mode LIST: selected payment mode is never inferred or downgraded by the transaction builder.
  marketPrivacyMode?: 'full' | 'semi';
  marketReferralCode?: string;
}

export type TransactionState =
  | { status: 'proving' }
  | { status: 'signed'; txid: string; operationStep?: TransactionOperationStep }
  | { status: 'mempool'; txid: string; operationStep?: TransactionOperationStep }
  | { status: 'confirmed'; txid: string; height: number; operationStep?: TransactionOperationStep;
      // A MINT whose referral did not hold in the chain: what it bought and what was confirmed (atomic ZSAT).
      mintShortfall?: MintShortfall }
  | { status: 'failed';
      reason: { code: string; messageKey: string; detail?: string; values?: Record<string, string | number> };
      relayRetry?: { nodeUrl: string; quoteId: string }; mintReferral?: MintReferralOutcome;
      // A MINT stopped over its referral, with nothing sent: the confirmation opens again and says why.
      mintReferralStop?: true;
      // An earlier step of this operation merged notes and is confirmed: the reason is about the step after it.
      afterMerge?: boolean;
      // A CANCEL of several listings: the ones already confirmed, of total. The reason is about the next one.
      cancelled?: { txids: string[]; total: number };
      // The failed step's own transaction (sent-transaction-error.ts): sent, partly or maybe. Absent: not sent.
      sent?: 'yes' | 'partly' | 'maybe'; txid?: string };

// A "btc-10pct" MINT's referral: whether it pays one (referralSats to the referrer's payout script), or why not.
// entered: the referrer paid is the one the referral code entered names (not one the payer address is bound to).
export type MintShortfall = { allocatedAtomic: string; expectedAtomic: string; reason: string | null };
export type MintReferralOutcome = { paid: boolean; entered: boolean; referrerPk: string | null; referralSats: string;
  payoutScriptHex: string | null; ignoredReason: string | null };

// One transaction of an operation that sends several, each confirmed before the next. 'cancel': a CANCEL of several
// listings sends one per listing; without the step its first "Confirmed" read as all done (regtest 2026-11-28).
export interface TransactionOperationStep {
  kind: 'merge' | 'spend' | 'cancel';
  number: number;
  total: number;
}

export interface ApiBalance {
  availableZsat: bigint;
  availableAtomic?: bigint;
  pendingZsat: bigint;
  pendingAtomic?: bigint;
  voucherCount: bigint;
  pendingVoucherCount?: bigint;
  // Nodes mode: refund notes not yet proven in the note tree by a second node; not part of availableZsat.
  pendingRefundZsat?: bigint;
  pendingRefundAtomic?: bigint;
  // Nodes mode: spendable refunds that only the single configured node has placed in the note tree.
  singleNodeRefundZsat?: bigint;
  singleNodeRefundAtomic?: bigint;
  // Nodes mode: another node reported a different note-tree root for a refund.
  refundDisputed?: boolean;
  unrecognizedCommitmentCount?: number;
  // Nodes mode: the other nodes did not all confirm the note tree root the scan reached; the balance is one node's.
  scanRootUnchecked?: boolean;
}

export interface ApiClaimRecord {
  id: string;
  amountAtomic: AtomicZsat;
  // Nodes mode: the key that must prove ownership in the CLAIM (a MINT's buyer key, or the wallet for a reward).
  ownerId?: string;
}

export interface ApiRecentTransaction {
  id: string;
  kind: TransactionKind;
  status: 'confirmed';
  height: number;
}

export interface ApiListing {
  id: string;
  priceSatsPerZsat: bigint;
  amountAtomic: bigint;
  lotCount: number;
  status: 'open' | 'filled' | 'cancelled' | 'pending';
  // Stake record that earns this listing's node share; null = none qualified (share goes to the project income
  // address); absent before the listing is on chain.
  assignedStakeTxid?: string | null;
  lots?: Array<Pick<ApiMarketLot, 'lotIndex' | 'valueAtomic' | 'status'
    | 'anchorSpentInMempool' | 'anchorSpendingTxid'>>;
}

// The open lots and whether the node holds more than were read (MAX_DISPLAYED_LOTS, the cheapest): higher prices may
// then hold more ZSAT than the ladder shows (Fable seventh review L-1).
export type ApiMarketLadder = { lots: ApiMarketLot[]; capped: boolean };

export interface ApiMarketLot {
  listingId: string;
  lotIndex: number;
  valueAtomic: string;
  priceSats: string;
  unitPriceSats: number;
  status: 'open' | 'upgrade_expired' | 'filled' | 'cancelled';
  height: number | null;
  txIndex: number | null;
  assignedStakeTxid?: string | null;
  anchorSpentInMempool?: boolean;
  anchorSpendingTxid?: string;
}

export interface ApiNetworkStatus {
  // The consensus rule version the nodes report in /status; absent or null when no node reported one.
  ruleVersion?: number | null;
  // /status.stats.minimumStakeAtomic: the minimum STAKE of the next block's rule version, as a decimal string.
  minimumStakeAtomic?: string | null;
  nodeWarnings?: Array<{ url: string; code: string; field?: string }>;
  // How many nodes the display check that read this data compared, of those it asked (DisplayNodeCoverage).
  displayNodes?: { compared: number; configured: number };
  nodeDigest?: NodeDigestStatusView;
  singleNode?: boolean;
  stage: NetworkStage;
  // False before the second phase of a launch in two phases (node/launch-phase.ts).
  phaseTwoOpen: boolean;
  digestConsensusRecord: DigestConsensusRecord | null;
  bitcoinHeight: number;
  nodeCount: number | null;
  observerNodeCount: number | null;
  stakedNodeCount: number | null;
  openingNodeThreshold: number | null;
  openingWarmupBlocks: number | null;
  openingWarmupElapsedBlocks: number | null;
  fallbackHeight: number | null;
  totalStakedAtomic: bigint | null;
  statusRoot: string;
  matchingNodeCount: number | null;
  mintedShares: number;
  totalShares: number;
  currentMintStage: number | null;
  currentMintPriceSatsPerZsat: number | null;
  mintRemainingBlocks: number | null;
  raisedSats: bigint | null;
  treasuryAddress: string | null;
  marketPriceSatsPerZsat: number | null;
  nextPriceEvaluationHeight: number | null;
  recentTrades: Array<{ priceSatsPerZsat: number; lotCount: number; height: number }> | null;
  volume24hSats: bigint | null;
  cumulativeBurnAtomic: bigint | null;
  totalSupplyAtomic: bigint | null;
  issuedAtomic: bigint | null;
}

export interface DigestConsensusRecord {
  status: string;
  activeStakeCount: number;
  height?: number;
  computedStateRoot?: string | null;
  digests?: Array<{ height: number; stateRoot: string }>;
}

// The status page's rule upgrade section, from the full node check, never from the display check (Fable review
// 2026-11-25, C6 and B6): what the nodes agree on, not what one node says.
export interface ApiUpgradeStatus {
  // The proposals the agreeing nodes report alike (upgrade-proposal-agreement.ts); null when none sends a list.
  proposals: AgreedUpgradeProposals | null;
  // The chain height the agreeing nodes were compared at.
  height: number;
  // The last block in which the anchor node alone decides on proposals (upgradeGuardianEnd), from the mint start and
  // close two thirds of the agreeing nodes report alike; null when none applies or they do not agree.
  guardianEndHeight: number | null;
}

export interface ZsatApi {
  getReferrerPayoutStatus(code: string): Promise<ReferrerPayoutStatus>;
  getNetworkStatus(): Promise<ApiNetworkStatus>;
  getUpgradeStatus(): Promise<ApiUpgradeStatus>;
  getNodeDirectory(): Promise<NodeDirectory>;
  getSnapshot(): Promise<NodeSnapshot>;
  getBalance(): Promise<ApiBalance>;
  getPendingClaims(): Promise<bigint>;
  getPendingClaimRecords(): Promise<ApiClaimRecord[]>;
  getRecentTransactions(): Promise<ApiRecentTransaction[]>;
  getVoucherCount(): Promise<bigint>;
  getMarketLadder(): Promise<ApiMarketLadder>;
  getMyListings(): Promise<ApiListing[]>;
  getReferralData(): Promise<NodeSnapshot['referral']>;
  getNodeData(): Promise<NodeSnapshot['node']>;
  setStage(stage: NetworkStage): Promise<NodeSnapshot>;
  advanceBlock(): Promise<NodeSnapshot>;
  reset(): Promise<NodeSnapshot>;
  mint(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  claim(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  referrerRegistration(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  transfer(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  transferVouchers(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  buyVouchers(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  list(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  buy(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  cancel(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  stake(summary: TransactionSummary): AsyncGenerator<TransactionState>;
  unstake(summary: TransactionSummary): AsyncGenerator<TransactionState>;
}
