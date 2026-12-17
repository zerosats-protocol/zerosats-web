import { refusedFeeRateValues } from '../fees/fee-rate-agreement';
import { MAX_CLAIM_OWNERS, STATUS_DIGEST_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';

const walletErrorKeys: Record<string, string> = {
  BUY_REFERRAL_INVALID_FORMAT: 'market.referralStatus.invalid-format',
  BUY_REFERRAL_ADDRESS_NOT_CODE: 'market.referralStatus.address-not-code',
  BUY_REFERRAL_NOT_ELIGIBLE: 'market.referralStatus.not-eligible',
  BUY_REFERRAL_REFERRER_UNREGISTERED: 'market.referralStatus.referrer-unregistered',
  BUY_REFERRAL_OWN_CODE: 'market.referralStatus.own-code',
  BUY_REFERRAL_BOUND_TO_OTHER: 'market.referralStatus.bound-to-other',
  BUY_REFERRAL_UNVERIFIED: 'market.referralStatus.unverified',
  REFERRER_PAYOUT_CHANGE_TOO_SOON: 'errors.referrerPayoutChangeTooSoon',
  REFERRER_PAYOUT_NOT_TAPROOT: 'errors.referrerPayoutNotTaproot',
  REFERRER_REGISTRATION_NOT_RECORDED: 'errors.referrerRegistrationNotRecorded',
  REFERRER_OWNER_CHANGED: 'errors.referrerOwnerChanged',
  REFERRER_PAYOUT_UNCHANGED: 'errors.referrerPayoutUnchanged',
  REFERRER_PAYOUT_IS_STAKE_SCRIPT: 'errors.referrerPayoutIsStakeScript',
  STAKE_PAYOUT_IS_REFERRER_SCRIPT: 'errors.stakePayoutIsReferrerScript',
  // A phase two transaction before phase two is open (validator payload-rule-guard.mjs).
  PHASE_TWO_NOT_OPEN: 'launchPhase.body',
  WALLET_SIGNATURE_FAILED: 'errors.walletSignatureFailed',
  WALLET_REQUEST_REJECTED: 'errors.walletRequestRejected',
  LIST_LOT_BELOW_MINIMUM: 'errors.listLotBelowMinimum',
  LIST_RULE_VERSION_UNAVAILABLE: 'errors.listRuleVersionUnavailable',
  LIST_RULE_VERSION_UNSUPPORTED: 'errors.listRuleVersionUnsupported',
  UNOFFICIAL_ORIGIN: 'wallet.officialOriginRequired',
  SIGNATURE_BYTES_INVALID: 'errors.signatureBytesInvalid',
  WALLET_SIGNATURE_NOT_DETERMINISTIC: 'errors.walletSignatureNotDeterministic',
  WALLET_PUBLIC_KEY_UNAVAILABLE: 'errors.walletPublicKeyUnavailable',
  WALLET_PUBLIC_KEY_NOT_FOR_ADDRESS: 'errors.walletPublicKeyNotForAddress',
  WALLET_SIGNATURE_NOT_BY_ACCOUNT: 'errors.walletSignatureNotByAccount',
  STATUS_VIEW_MISMATCH: 'errors.statusViewMismatch',
  BUY_DATA_UNVERIFIED: 'errors.buyDataUnverified',
  BUY_DATA_RETRY_LATER: 'errors.buyDataRetryLater',
  BUY_PROOF_INCOMPLETE: 'errors.buyDataUnverified',
  BUY_LOT_UNAVAILABLE: 'errors.buyLotUnavailable',
  PROTOCOL_VALUE_UNSET: 'errors.protocolValueUnset',
  PAYOUT_SCRIPT_IN_USE_BY_STAKE: 'errors.payoutScriptInUseByStake',
  // checkPayoutScriptRole preflight: not a Taproot payout script, or the status view lacked the role lists.
  INVALID_PAYOUT_SCRIPT: 'errors.payoutAddressNotTaproot',
  PAYOUT_ROLES_UNAVAILABLE: 'errors.payoutRoleUnchecked',
  RELAY_QUOTE_REQUIRED: 'errors.relayQuoteRequired',
  // H1: the relay node must be in the validator's valid node payout set (relay-node-check.ts).
  RELAY_NODE_NOT_VALID: 'errors.relayNodeNotValid',
  RELAY_NODE_NO_DIGEST: 'errors.relayNodeNoDigest',
  RELAY_NODE_DIGEST_STALE: 'errors.relayNodeDigestStale',
  RELAY_NODE_UNCHECKED: 'errors.relayNodeUnchecked',
  // The node itself refuses to quote while its payout script is not a valid staked node's (validator 50c4907af).
  RELAY_NODE_NOT_STAKED: 'errors.relayNodeNotValid',
  RELAY_DISABLED: 'errors.relayDisabled',
  INSUFFICIENT_NODE_FUNDS: 'errors.relayNodeFunds',
  RELAY_ADVANCE_LIMIT: 'errors.relayAdvanceLimit',
  QUOTE_LIMIT: 'errors.relayQuoteLimit',
  RATE_LIMITED: 'errors.relayRateLimited',
  QUOTE_EXPIRED: 'errors.relayQuoteExpired',
  RELAY_DRAFT_INVALID: 'errors.relayDraftInvalid',
  RELAY_RESPONSE_INVALID: 'errors.relayResponseInvalid',
  RELAY_QUOTE_INVALID: 'errors.relayQuoteInvalid',
  RELAY_RETRY_FAILED: 'errors.relayRetryFailed',
  RELAY_CANCEL_FAILED: 'errors.relayCancelFailed',
  QUOTE_NOT_CANCELLABLE: 'errors.relayCancelFailed',
  QUOTE_IN_PROGRESS: 'errors.relayQuoteInProgress',
  RELAY_SUBMIT_FAILED: 'errors.relaySubmitFailed',
  PROOF_ARTIFACT_MISMATCH: 'errors.proofArtifactMismatch',
  // The referrer payout sequence must be confirmed by agreeing nodes before a payout script goes into a CLAIM.
  REFERRER_PAYOUT_SEQ_UNCONFIRMED: 'errors.referrerPayoutSeqUnconfirmed',
  // Nodes disagree: signing waits, as for NODE_DISAGREEMENT.
  REFERRER_PAYOUT_SEQ_MISMATCH: 'errors.nodesDisagree',
  NODE_STATE_ROOT_MISMATCH: 'errors.nodesDisagree',
  NODE_DISAGREEMENT: 'errors.nodesDisagree',
  // The agreeing nodes do not all report the local note tree's root (agreed-note-root.ts).
  NOTE_ROOT_NOT_AGREED: 'errors.nodesDisagree',
  // Before a spend no agreeing node proved its notes unspent, or the proof showed one spent (unspent-nullifiers.ts).
  NOTE_SPENT_UNCHECKED: 'errors.noteSpentUnchecked',
  NOTE_ALREADY_SPENT: 'errors.noteAlreadySpent',
  // The relay node refuses, before it signs, a note that is spent on chain or by a transaction in its mempool.
  NULLIFIER_ALREADY_SPENT: 'errors.noteSpentElsewhere',
  // A MINT with two or more nodes configured waits for another node to confirm the scan (node-transactions.ts).
  MINT_SCAN_UNCONFIRMED: 'errors.mintScanUnconfirmed',
  // Two or more nodes configured, and only one agrees or confirmed the scan (second-node-rule.ts).
  SINGLE_NODE_SPEND_BLOCKED: 'errors.singleNodeSpendBlocked',
  NODE_SYNCING: 'errors.relayNodeSyncing',
  // A part of the site loaded on demand did not load (node-client-errors.ts): reload the page.
  SITE_MODULE_UNAVAILABLE: 'errors.siteModuleUnavailable',
  // Rule upgrades (validator 4f68efee0; payload-rule-version.ts and excludeOutdatedNodes).
  UPGRADE_QUIET_PERIOD: 'errors.upgradeQuietPeriod',
  NODE_UPGRADE_REQUIRED: 'errors.nodeUpgradeRequired',
  RULE_VERSION_DISAGREEMENT: 'errors.ruleVersionDisagreement',
  RULE_VERSION_UNSUPPORTED: 'errors.ruleVersionUnsupported',
  RULE_VERSION_UNAVAILABLE: 'errors.ruleVersionUnavailable',
  NODE_OUTDATED: 'errors.nodeOutdated',
  // The validator's builders (cbb749bb4) and relay check the same rule state again.
  NODE_NOT_CURRENT: 'errors.nodeUpgradeRequired',
  STATUS_RULE_VERSION_MISSING: 'errors.ruleVersionUnavailable',
  STATUS_UPGRADE_MISSING: 'errors.ruleVersionUnavailable',
  RULE_VERSION_MISMATCH: 'errors.ruleVersionMismatch',
  SINGLE_NODE_COMPARED: 'errors.singleNodeCompared',
  NODE_AGREEMENT_NOT_TRADEABLE: 'errors.singleNodeCompared',
  STAKE_MINIMUM_UNKNOWN: 'node.stakeAmountError.minimumUnknown',
  WALLET_NOT_CONNECTED: 'errors.walletNotConnected',
  WALLET_DISCONNECTED: 'errors.walletDisconnected',
  WALLET_ACCOUNT_CHANGED: 'errors.walletAccountChanged',
  WALLET_LOCKED: 'errors.walletLocked',
  WALLET_UTXOS_UNAVAILABLE: 'errors.walletUtxosUnavailable',
  FUNDING_OUTPUTS_NEEDED: 'errors.fundingOutputsNeeded',
  FUNDING_SPLIT_REQUIRED: 'errors.fundingSplitRequired',
  INSUFFICIENT_FUNDS: 'errors.insufficientFunds',
  // Batch referrer registrations chain one commit and reveal per identity from a single wallet output.
  INSUFFICIENT_REGISTRATION_FUNDS: 'errors.insufficientRegistrationFunds',
  FUNDING_OUTPUTS_EMPTY: 'errors.fundingOutputsEmpty',
  TRANSACTION_NOT_SENT: 'errors.transactionNotSent',
  // Next-version item 4: the failures that used to fall back on TRANSACTION_NOT_SENT say what went wrong.
  TRANSACTION_SUMMARY_INVALID: 'errors.transactionSummaryInvalid',
  TRANSACTION_BUILD_INVALID: 'errors.transactionBuildInvalid',
  NODE_CONFIG_INCOMPLETE: 'errors.nodeConfigIncomplete',
  BROADCAST_TXID_INVALID: 'errors.broadcastTxidInvalid',
  FUNDING_OUTPUT_TOO_SMALL: 'errors.fundingOutputTooSmall',
  CLAIM_RECORDS_CHANGED: 'errors.claimRecordsChanged',
  CLAIM_TERMS_CHANGED: 'errors.claimTermsChanged',
  MINT_TERMS_CHANGED: 'errors.mintTermsChanged',
  // Twenty-fifth review L-3: the MINT's key index is held by another draft or was already given to the wallet to sign
  // (a signing request cancelled earlier on this page; MINT_KEY_INDEX_USED, validator 3f17ec093): a reload reads the
  // next free index from the chain. A MINT sent and not yet confirmed also holds it, and a reload before it confirms
  // would reuse its index (M-2), so the copy says to wait for that confirmation first (twenty-sixth review).
  MINT_KEY_INDEX_USED: 'errors.mintKeyIndexInUse',
  MINT_KEY_INDEX_DRAFTED: 'errors.mintKeyIndexInUse',
  MINT_KEY_INDEX_NOT_HELD: 'errors.mintKeyIndexInUse',
  MINT_KEY_INDEX_ALREADY_SIGNING: 'errors.mintKeyIndexInUse',
  // "btc-10pct" MINT referral (mint-referral-btc.ts): the nodes asked did not agree on the referrer's facts, or a node
  // runs another MINT rule; a referral other than the one entered is shown in the confirmation instead.
  MINT_REFERRAL_UNCONFIRMED: 'errors.mintReferralUnconfirmed',
  MINT_REFERRAL_FACTS_MISMATCH: 'errors.mintReferralUnconfirmed',
  MINT_REFERRAL_MISMATCH: 'errors.mintReferralUnconfirmed',
  MINT_REFERRAL_MODE_MISMATCH: 'errors.mintReferralModeMismatch',
  MINT_REFERRAL_CHANGED: 'errors.mintReferralChanged',
  MINT_WITHOUT_REFERRAL_UNSUPPORTED: 'errors.mintReferralModeMismatch',
  MINT_REFERRAL_CHANGED_AFTER_SIGNING: 'errors.mintReferralChangedSigned',
  MINT_REFERRAL_IN_FLIGHT: 'errors.mintReferralInFlight',
  MINT_CHANGE_IS_REFERRER_SCRIPT: 'errors.mintChangeIsReferrer',
  FEE_RATES_DISAGREE: 'errors.feeRatesDisagree',
  NETWORK_FEE_CHANGED: 'errors.networkFeeChanged',
  CLAIM_TOO_MANY_OWNERS: 'errors.claimTooManyOwners',
  MINT_NOT_STARTED: 'errors.mintNotStarted',
  MINT_ENDED: 'claim.ready',
  TRANSFER_NOTES_CHANGED: 'errors.transferNotesChanged',
  TRANSFER_VOUCHERS_INSUFFICIENT: 'errors.transferVouchersInsufficient',
  // The validator's note selection: the wallet's notes do not hold the vouchers the spend pays.
  INSUFFICIENT_CREDITS: 'errors.transferVouchersInsufficient',
  // Notes are held back by this wallet's own unconfirmed transaction (pending-note-spends.ts).
  NOTES_PENDING_CONFIRMATION: 'errors.notesPendingConfirmation',
  TRANSFER_MERGE_REQUIRED: 'errors.transferMergeRequired',
  TRANSFER_AMOUNT_INVALID: 'errors.transferAmountInvalid',
  VOUCHER_BUY_INVALID_COUNT: 'errors.voucherBuyInvalidCount',
  VOUCHER_BUY_TERMS_CHANGED: 'errors.voucherBuyTermsChanged',
  ANCHOR_PRESIGNS_UNAVAILABLE: 'errors.anchorPresignsUnavailable',
  BUY_LOT_DUPLICATE: 'errors.buyLotDuplicate',
  BUY_LOT_TAKEN: 'errors.buyLotTaken',
  BUY_TERMS_CHANGED: 'errors.buyTermsChanged',
  // A1 (validator 4c4694322): a lot a rule upgrade expired is no longer offered for sale; buildBuy and the BUY proof
  // view refuse it unless the caller opts in, which this page never does.
  BUY_LOT_UPGRADE_EXPIRED: 'errors.buyLotUpgradeExpired',
  CANCEL_NOT_OWNED: 'errors.cancelNotOwned',
  CANCEL_ANCHOR_NOT_OWNED: 'errors.cancelAnchorNotOwned',
  CANCEL_LISTING_NOT_FOUND: 'errors.cancelListingNotFound',
  CANCEL_LOT_NOT_OPEN: 'errors.cancelLotNotOpen',
  CANCEL_LOT_TRADING: 'errors.cancelLotTrading',
  CANCEL_ANCHOR_DATA_INVALID: 'errors.cancelAnchorDataInvalid',
  CANCEL_ANCHOR_KEY_REQUIRED: 'errors.cancelAnchorKeyRequired',
  MARKET_PAYMENT_MODE_REQUIRED: 'errors.marketPaymentModeRequired',
  MARKET_CLOSED: 'errors.marketClosed',
  PRICE_CHANGED: 'errors.priceChanged',
  LIST_REF_HEIGHTS_MISSING: 'errors.marketPricesNotReady',
  LIST_REF_HEIGHT_UNAVAILABLE: 'errors.marketPricesNotReady',
  STAKE_NOTES_CHANGED: 'errors.stakeNotesChanged',
  STAKE_AMOUNT_BELOW_MINIMUM: 'errors.stakeAmountBelowMinimum',
  STAKE_PAYOUT_UTXOS_EMPTY: 'errors.stakePayoutUtxosEmpty',
  STAKE_PAYOUT_SCRIPT_INVALID: 'errors.stakePayoutScriptInvalid',
  STAKE_PAYOUT_SCRIPT_MISMATCH: 'errors.stakePayoutScriptMismatch',
  CARRIER_CONFIRMATION_HEIGHT_REQUIRED: 'errors.carrierConfirmationHeightRequired',
  CARRIER_INPUT_INVALID: 'errors.carrierInputInvalid',
  STAKE_PAYOUT_ADDRESS_INVALID: 'errors.stakePayoutAddressInvalid',
  STAKE_NODE_PUBLIC_KEY_INVALID: 'errors.stakeNodePublicKeyInvalid',
  UNSTAKE_SIGNATURE_INVALID: 'node.unstakeSignatureInvalid',
  // buildUnstake's own check (validator e0563c6e2) refuses the same way.
  NODE_UNSTAKE_SIGNATURE_INVALID: 'node.unstakeSignatureInvalid',
  UNSTAKE_NOT_OWNED: 'node.unstakeNotOwned',
  UNSTAKE_TERMS_CHANGED: 'node.unstakeTermsChanged',
  ADDRESS_TYPE_NOT_ALLOWED: 'errors.stakePayoutAddressTypeNotAllowed',
  SCAN_CACHE_CLEAR_FAILED: 'errors.scanCacheClearFailed',
};

export function getWalletErrorMessageKey(code: string): string | undefined {
  return walletErrorKeys[code];
}

// The values a message needs besides the code: protocol numbers, always read from the validator's constants, and the
// fee rates of the latest refusal.
export function getWalletErrorMessageValues(code: string): Record<string, string> | undefined {
  if (code === 'CLAIM_TOO_MANY_OWNERS') return { max: String(MAX_CLAIM_OWNERS) };
  if (code === 'RELAY_NODE_DIGEST_STALE') return { blocks: String(STATUS_DIGEST_INTERVAL_BLOCKS) };
  if (code === 'FEE_RATES_DISAGREE' || code === 'NETWORK_FEE_CHANGED') return refusedFeeRateValues();
  return undefined;
}

export const WALLET_ERROR_CODES_WITH_COPY = Object.keys(walletErrorKeys);
