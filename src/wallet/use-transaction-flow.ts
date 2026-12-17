import { useRef, useState } from 'preact/hooks';
import { activeApi as api, type TransactionState, type TransactionSummary } from '../api';
import { canRefreshQuoteAutomatically, relayQuoteExpired } from './relay-quote-state';
import { getActiveDerivedWallet } from './derived-wallet-state';
import { forgetLocalBuys, pendingBuyFromSummary, rememberLocalBuy } from './local-buys';
import { mayCloseWithoutRelease, releaseUnusedQuote } from './relay-quote-lifecycle';

export function useTransactionFlow(refreshSnapshot: () => Promise<unknown>, feeRateSatPerVb?: number | null) {
  const [pendingTransaction, setPendingTransaction] = useState<{
    summary: TransactionSummary;
    onConfirmed?: () => void;
  } | null>(null);
  const [transactionState, setTransactionState] = useState<TransactionState | null>(null);
  // The txid of this page's own BUY while it is unconfirmed, so its lots show as trading here at once.
  const [localBuyTxid, setLocalBuyTxid] = useState<string | null>(null);
  const localBuyTxidRef = useRef<string | null>(null);
  const refreshingRelayQuote = useRef(false);
  const pendingActionInFlight = useRef(false);
  const pendingGeneration = useRef(0);
  const automaticRefreshes = useRef(0);
  const unreleasedQuoteId = useRef<string | null>(null);
  const refreshFullTransferQuote = async (summary: TransactionSummary, automatic = false, nodeReleased = false) => {
    const generation = pendingGeneration.current;
    const isVoucherTransfer = summary.kind === 'voucher-transfer';
    if (pendingActionInFlight.current || refreshingRelayQuote.current || (isVoucherTransfer
      ? !summary.voucherTransferRecipient || summary.voucherTransferCount === undefined
      : !summary.transferRecipient || summary.transferAmountAtomic === undefined)) return;
    if (automatic && !canRefreshQuoteAutomatically(automaticRefreshes.current)) {
      setPendingTransaction(null);
      setTransactionState({
        status: 'failed', reason: { code: 'QUOTE_EXPIRED', messageKey: 'errors.relayQuoteExpiredAgain' },
      });
      return;
    }
    if (automatic) automaticRefreshes.current += 1;
    refreshingRelayQuote.current = true;
    try {
      await releaseUnusedQuote(summary, nodeReleased);
      const availableVouchers = await api.getVoucherCount();
      const { refreshRelayQuoteSummary } = await import('./refresh-transfer-quote');
      const refreshed = await refreshRelayQuoteSummary(summary, availableVouchers);
      if (generation !== pendingGeneration.current) {
        await releaseUnusedQuote(refreshed);
        return;
      }
      // Only a dialog still waiting on a full-privacy quote takes the new one: a dialog closed or switched to semi
      // privacy during the refresh stays as the user left it.
      setPendingTransaction((current) => (current?.summary.transferRelayQuote
        ? { ...current, summary: refreshed }
        : current));
      setTransactionState(null);
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code) : 'RELAY_UNKNOWN';
      const { getWalletErrorMessageKey, getWalletErrorMessageValues } = await import('./error-message-key');
      const values = getWalletErrorMessageValues(code);
      setTransactionState({ status: 'failed', reason: {
        code,
        messageKey: getWalletErrorMessageKey(code) ?? 'errors.relayUnknown',
        ...(values ? { values } : {}),
      } });
    } finally {
      refreshingRelayQuote.current = false;
    }
  };
  // A BUY in the mempool marks its lots as trading here and shows as a pending history row until it confirms.
  const trackLocalBuy = (summary: TransactionSummary, state: TransactionState) => {
    // A sent BUY that no confirmation was seen for still holds its lots.
    if (state.status === 'failed' && state.sent === 'yes') return;
    const ownerPk = getActiveDerivedWallet()?.ownerPk;
    if (state.status === 'mempool') {
      setLocalBuyTxid(state.txid);
      const entry = pendingBuyFromSummary(summary, state.txid);
      if (ownerPk && entry) rememberLocalBuy(ownerPk, entry);
    }
    if (state.status === 'confirmed' || state.status === 'failed') setLocalBuyTxid(null);
    if (state.status === 'failed' && localBuyTxidRef.current) forgetLocalBuys(new Set([localBuyTxidRef.current]));
    localBuyTxidRef.current = state.status === 'mempool' ? state.txid : null;
  };
  const startTransaction = async () => {
    if (!pendingTransaction || pendingActionInFlight.current) return;
    const { summary, onConfirmed } = pendingTransaction;
    if (summary.transferRelayQuote
      && relayQuoteExpired(summary.transferRelayExpiresAt ?? 0, Date.now())) {
      await refreshFullTransferQuote(summary, true);
      return;
    }
    setPendingTransaction(null);
    setTransactionState(null);
    const method = summary.kind === 'referrer-registration' ? api.referrerRegistration
      : summary.kind === 'voucher-transfer' ? api.transferVouchers
      : summary.kind === 'voucher-buy' ? api.buyVouchers
      : api[summary.kind] as (value: TransactionSummary) => AsyncGenerator<TransactionState>;
    for await (const state of method(summary)) {
      if (state.status === 'failed' && state.reason.code === 'QUOTE_EXPIRED') {
        setPendingTransaction({ summary, onConfirmed });
        await refreshFullTransferQuote(summary, true, true);
        return;
      }
      // A MINT whose referral is not the one entered: the confirmation shows what the builder found (mintReferral).
      if (state.status === 'failed' && state.mintReferral) {
        setPendingTransaction({ summary: { ...summary, mintReferral: state.mintReferral, mintReferralStop: undefined },
          onConfirmed });
        return;
      }
      if (state.status === 'failed' && state.mintReferralStop) {
        setPendingTransaction({ summary: { ...summary, mintReferral: undefined,
          mintReferralStop: state.reason.messageKey }, onConfirmed });
        return;
      }
      setTransactionState(state);
      // A lot another buyer took first, or a fee that rose: read again, so the page stops offering it.
      if (state.status === 'failed' && ['BUY_LOT_UNAVAILABLE', 'NETWORK_FEE_CHANGED'].includes(state.reason.code)) {
        await refreshSnapshot();
      }
      if (summary.kind === 'buy') trackLocalBuy(summary, state);
      if (state.status === 'confirmed') {
        await refreshSnapshot();
        onConfirmed?.();
      }
    }
  };
  const requestTransaction = (summary: TransactionSummary, onConfirmed?: () => void) => {
    automaticRefreshes.current = 0;
    pendingGeneration.current += 1;
    // The page's fee on this summary comes from this rate; signing compares (fee-rate-agreement.ts).
    setPendingTransaction({ summary: { ...summary, confirmedFeeRateSatPerVb: feeRateSatPerVb ?? undefined },
      onConfirmed });
  };
  const cancelPendingTransaction = async (clear = true): Promise<boolean> => {
    if (!pendingTransaction) return true;
    if (pendingActionInFlight.current) return false;
    pendingActionInFlight.current = true;
    try {
      await releaseUnusedQuote(pendingTransaction.summary);
      pendingGeneration.current += 1;
      if (clear) setPendingTransaction(null);
      return true;
    } catch (error) {
      const { summary } = pendingTransaction;
      if (mayCloseWithoutRelease(summary, unreleasedQuoteId.current, Date.now())) {
        pendingGeneration.current += 1;
        if (clear) setPendingTransaction(null);
        return true;
      }
      unreleasedQuoteId.current = summary.transferRelayQuote?.quoteId ?? null;
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code) : 'RELAY_CANCEL_FAILED';
      const { getWalletErrorMessageKey } = await import('./error-message-key');
      setTransactionState({ status: 'failed', reason: {
        code, messageKey: getWalletErrorMessageKey(code) ?? 'errors.relayCancelFailed',
      } });
      return false;
    } finally {
      pendingActionInFlight.current = false;
    }
  };
  const switchPendingTransferToSemi = async () => {
    if (!pendingTransaction || !await cancelPendingTransaction(false)) return;
    setPendingTransaction((current) => current ? {
    ...current,
    summary: {
      ...current.summary,
      transferPrivacyMode: 'semi',
      voucherTransferPrivacyMode: current.summary.kind === 'voucher-transfer'
        ? 'semi' : current.summary.voucherTransferPrivacyMode,
      transferRelayQuote: undefined,
      transferRelayNodeUrl: undefined,
      transferVoucherDebit: 0n,
      voucherDebitCount: 0n,
      networkFeePayer: 'wallet',
    },
    } : null);
  };
  // The user's choice in the MINT confirmation: no referrer is paid, and the treasury gets the whole payment.
  const mintWithoutReferral = () => setPendingTransaction((current) => (current?.summary.kind === 'mint' ? { ...current,
    summary: { ...current.summary, mintReferral: undefined, mintReferralStop: undefined, mintWithoutReferral: true },
  } : current));
  const retryReveal = async () => {
    if (transactionState?.status !== 'failed' || !transactionState.relayRetry) return;
    let sentTxid: string | undefined;
    try {
      const { retryRelayReveal } = await import('../api/relay-retry-reveal');
      const { nodeTxBackend } = await import('./node-tx-backend');
      const { ACTIVE_NETWORK } = await import('../node/network');
      const result = await retryRelayReveal({ ...transactionState.relayRetry, network: ACTIVE_NETWORK });
      sentTxid = result.revealTxid;
      setTransactionState({ status: 'signed', txid: result.commitTxid });
      setTransactionState({ status: 'mempool', txid: result.revealTxid });
      const backend = await nodeTxBackend();
      const { CONFIRMATION_POLL_MS, CONFIRMATION_TIMEOUT_MS } = await import('./node-transaction-shared');
      const height = await backend.awaitConfirmation(result.revealTxid, {
        timeoutMs: CONFIRMATION_TIMEOUT_MS,
        pollMs: CONFIRMATION_POLL_MS,
      });
      setTransactionState({ status: 'confirmed', txid: result.revealTxid, height });
      await refreshSnapshot();
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code) : 'RELAY_RETRY_FAILED';
      const { getWalletErrorMessageKey } = await import('./error-message-key');
      setTransactionState({ status: 'failed', reason: {
        code,
        messageKey: sentTxid ? 'errors.sentNotConfirmed' : getWalletErrorMessageKey(code) ?? 'errors.relayUnknown',
      }, ...(sentTxid ? { sent: 'yes', txid: sentTxid } : { relayRetry: transactionState.relayRetry }) });
    }
  };
  return {
    pendingTransaction,
    setPendingTransaction,
    transactionState,
    setTransactionState,
    refreshFullTransferQuote,
    startTransaction,
    requestTransaction,
    cancelPendingTransaction,
    switchPendingTransferToSemi,
    mintWithoutReferral,
    retryReveal,
    localBuyTxid,
  };
}
