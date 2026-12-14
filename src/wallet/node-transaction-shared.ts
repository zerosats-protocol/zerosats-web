import type { TransactionOperationStep, TransactionState } from '../api/types';
import { MARKET_DUST_THRESHOLD_SATS } from 'zerosats-validator/consensus/params';
import type { FundingUtxo } from './wallet-utxos';
import type { DerivedWallet } from './key-derivation';
import type { ScannedNote } from './scan-cursor';
import { forgetNodeWalletScan } from '../api/node-wallet-balance';
import { loadWalletBrowser } from './wallet-browser-loader';
import { nodeTxBackend } from './node-tx-backend';
import { mintStartHeight } from '../node/network-params';
import { createSpendKeyLookup, spendSecretFor } from './note-spend-keys';
import { requireUnspentNotes } from './unspent-nullifiers';
import { afterSent, markSent, sentMarkOf } from './sent-transaction-error';

export const CONFIRMATION_TIMEOUT_MS = 3 * 60 * 60_000;
export const CONFIRMATION_POLL_MS = 15_000;

export function codedError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

export function fundingOutputError(code: string, message: string, utxos: readonly FundingUtxo[]) {
  const totalSats = utxos.reduce((sum, utxo) => sum + BigInt(utxo.amountSats), 0n);
  return Object.assign(codedError(code, message), {
    detail: `Wallet UTXOs: ${utxos.length}; total: ${totalSats} sats`,
  });
}

export function byAmount(utxos: readonly FundingUtxo[]): FundingUtxo[] {
  return [...utxos].sort((left, right) => {
    const difference = BigInt(left.amountSats) - BigInt(right.amountSats);
    return difference === 0n ? 0 : difference < 0n ? -1 : 1;
  });
}

export function ownOpenListingAnchorOutpoints(
  statusView: Record<string, unknown>,
  cursorListings: readonly Record<string, unknown>[],
): Set<string> {
  const ownListingIds = new Set(cursorListings.map((listing) => listing.listingTxid)
    .filter((txid): txid is string => typeof txid === 'string').map((txid) => txid.toLowerCase()));
  const market = statusView.market as { listings?: unknown } | undefined;
  const listings = Array.isArray(market?.listings) ? market.listings : [];
  const excluded = new Set<string>();
  for (const listing of listings) {
    if (!isRecord(listing)) continue;
    const listingId = listing.id ?? listing.txid ?? listing.listingTxid;
    if (typeof listingId !== 'string' || !ownListingIds.has(listingId.toLowerCase())) continue;
    if (!Array.isArray(listing.lots)) {
      throw codedError('STATUS_VIEW_MISMATCH', 'an owned market listing has no lot records');
    }
    for (const lot of listing.lots) {
      if (!isRecord(lot)) {
        throw codedError('STATUS_VIEW_MISMATCH', 'an owned market listing has an invalid lot record');
      }
      // An upgrade_expired lot keeps its anchor until the seller cancels it, so it is no funding either.
      if (lot.status !== 'open' && lot.status !== 'upgrade_expired') continue;
      if (!isRecord(lot.anchorOutpoint)) {
        throw codedError('STATUS_VIEW_MISMATCH', 'an open owned listing lot has no anchor outpoint');
      }
      const txid = lot.anchorOutpoint.txid;
      const index = lot.anchorOutpoint.vout;
      if (typeof txid !== 'string' || !/^[0-9a-f]{64}$/i.test(txid)
        || !Number.isSafeInteger(index) || Number(index) < 0 || Number(index) > 0xffffffff) {
        throw codedError('STATUS_VIEW_MISMATCH', 'an open owned listing lot has an invalid anchor outpoint');
      }
      excluded.add(`${txid.toLowerCase()}:${index}`);
    }
  }
  return excluded;
}

// Room for the commit transaction's own fee (one input, carrier and change outputs) above the carrier amount.
const COMMIT_FEE_VBYTES = 200n;

// The payload carrier is funded from one wallet output: the smallest that covers the network's carrier commit amount
// (statusView.config.market.carrier_commit_sats, the wallet's own consensus config) and the commit fee; the other
// outputs fund the transaction itself. Builders always make a fresh commit; no carrier output is ever reused.
export function splitCarrierFunding(
  utxos: readonly FundingUtxo[],
  statusView: Record<string, unknown>,
  feeRateSatVb: number,
  cursorListings: readonly Record<string, unknown>[],
  // A chain of commits (batch referrer registrations) takes one carrier and commit fee per transaction from one output,
  // and the last commit's change must stay above dust (validator prepareReferrerRegistrations).
  chainedCommits?: number,
): { carrier: FundingUtxo; funding: FundingUtxo[] } {
  if (utxos.length === 0) {
    throw fundingOutputError('FUNDING_OUTPUTS_EMPTY', 'wallet has no funding outputs', utxos);
  }
  const market = (statusView.config as { market?: { carrier_commit_sats?: unknown } } | undefined)?.market;
  const carrierCommitSats = market?.carrier_commit_sats;
  if (!Number.isSafeInteger(carrierCommitSats) || (carrierCommitSats as number) <= 0) {
    throw codedError('NODE_CONFIG_INCOMPLETE', 'the wallet config has no carrier commit amount');
  }
  const perCommit = BigInt(carrierCommitSats as number) + BigInt(feeRateSatVb) * COMMIT_FEE_VBYTES;
  const needed = chainedCommits === undefined
    ? perCommit
    : perCommit * BigInt(chainedCommits) + MARKET_DUST_THRESHOLD_SATS;
  const startHeight = mintStartHeight();
  const statusHeight = statusView.height;
  if (startHeight === null || !Number.isSafeInteger(statusHeight) || Number(statusHeight) < 0
    || Number(statusHeight) < startHeight) {
    throw codedError('CARRIER_CONFIRMATION_HEIGHT_REQUIRED', 'node height has not reached the MINT start height');
  }
  const excluded = ownOpenListingAnchorOutpoints(statusView, cursorListings);
  const available = utxos.filter((utxo) => !excluded.has(`${utxo.txid.toLowerCase()}:${utxo.index}`));
  const sorted = byAmount(available);
  const confirmed = sorted.filter((utxo) => Number.isSafeInteger(utxo.confirmedHeight)
    && utxo.confirmedHeight! >= startHeight && utxo.confirmedHeight! <= Number(statusHeight));
  const canFund = (utxo: FundingUtxo) => BigInt(utxo.amountSats) >= needed;
  const carrier = confirmed.find(canFund) ?? sorted.find(canFund);
  // No single output covers the carrier and its commit fee: the balance is too small for it, not the height.
  if (!carrier) {
    throw Object.assign(fundingOutputError('FUNDING_OUTPUT_TOO_SMALL', 'no output can fund the carrier', available),
      { minimumSats: needed.toString() });
  }
  // TEMPORARY: the validator may relax this check to statusView.height + 1; remove this shim then.
  // UniSat does not provide confirmation heights. Consensus checks only the commit's own on-chain height,
  // not its carrier input's confirmation height. Once the node reaches mint start, a commit built now can only
  // confirm later, so the node height satisfies the builder's current check. Trusting one node is a MAINNET BLOCKER.
  const selectedCarrier = { ...carrier, confirmedHeight: Number(statusHeight) };
  return { carrier: selectedCarrier, funding: sorted.filter((utxo) => utxo !== carrier) };
}

export async function finalizeRawTransactions(signedPsbts: readonly string[]): Promise<string[]> {
  const walletBrowser = await loadWalletBrowser();
  const finalized: unknown = walletBrowser.finalize([...signedPsbts]);
  const transactions = Array.isArray(finalized) ? finalized : [finalized];
  return transactions.map((transaction) => {
    const rawTransactionHex = typeof transaction === 'string'
      ? transaction
      : isRecord(transaction) && typeof transaction.rawTransactionHex === 'string'
        ? transaction.rawTransactionHex
        : null;
    if (rawTransactionHex === null || !/^(?:[0-9a-fA-F]{2})+$/.test(rawTransactionHex)) {
      throw codedError('TRANSACTION_BUILD_INVALID', 'wallet finalization returned an invalid transaction');
    }
    return rawTransactionHex;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function *sendAndFollow(
  backend: Awaited<ReturnType<typeof nodeTxBackend>>,
  signedPsbts: readonly string[],
  afterBroadcast?: (txid: string) => Promise<void>,
  operationStep?: TransactionOperationStep,
  afterConfirmed?: (txid: string) => Promise<void>,
  // Called once the transactions may be on the network: when the node accepted them, and also when the broadcast
  // failed without an answer from the node (timeout, lost response), which does not say they were refused.
  onPossiblyBroadcast?: () => void,
): AsyncGenerator<TransactionState> {
  const rawTransactions = await finalizeRawTransactions(signedPsbts);
  let txids: string[];
  try {
    txids = await backend.broadcast(rawTransactions);
  } catch (error) {
    if (nodeAnsweredWithRefusal(error)) throw error;
    onPossiblyBroadcast?.();
    // A commit the node already took keeps the mark the backend gave it.
    throw sentMarkOf(error) ? error : markSent(error, 'maybe');
  }
  onPossiblyBroadcast?.();
  const txid = txids[txids.length - 1];
  if (typeof txid !== 'string' || !/^[0-9a-f]{64}$/.test(txid)) {
    // Not TRANSACTION_NOT_SENT: the node took the transactions, so they may be on the network.
    throw codedError('BROADCAST_TXID_INVALID', 'node returned an invalid transaction id');
  }
  await afterSent(txid, async () => afterBroadcast?.(txid));
  const stepState = operationStep ? { operationStep } : {};
  yield { status: 'signed', txid, ...stepState };
  yield { status: 'mempool', txid, ...stepState };
  const height = await afterSent(txid, () => backend.awaitConfirmation(txid, {
    timeoutMs: CONFIRMATION_TIMEOUT_MS,
    pollMs: CONFIRMATION_POLL_MS,
  }));
  forgetNodeWalletScan();
  await afterConfirmed?.(txid);
  yield { status: 'confirmed', txid, height, ...stepState };
}

// Only a 4xx answer is the node refusing the transaction (invalid, or rejected by bitcoind). A 5xx answer (the node's
// RELAY_UNAVAILABLE after an RPC timeout, a proxy's 502 or 504) and no answer at all leave it open whether bitcoind
// already accepted the transaction.
function nodeAnsweredWithRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

// The scanned notes a step spends, each with the spend secret of its owner (note-spend-keys.ts). Secrets are derived
// here and never stored. Every flow that spends notes resolves them here, after choosing them and before building:
// so here, and only for these notes, one agreeing node proves them unspent (scan v2 item 5, unspent-nullifiers.ts).
// Asking for every spendable note would let the node link all of this wallet's notes (CTO, DESIGN-SCAN-V2 §7.4).
// unspentProof: 'later' for a relay quote, which proves nothing yet (the transfer proves its notes once confirmed);
// { onNode } to ask only that node (the one that quoted a relayed TRANSFER, seventeenth review L-3).
export async function resolveSelectedInputs(
  selected: readonly Record<string, unknown>[],
  available: readonly ScannedNote[],
  derived: DerivedWallet,
  scanNotes: readonly ScannedNote[] = available,
  unspentProof: 'later' | { onNode?: string } = {},
): Promise<{ note: ScannedNote; spendSecret: string }[]> {
  const keys = createSpendKeyLookup(derived, scanNotes);
  const resolved = await Promise.all(selected.map(async (selectedNote) => {
    const note = available.find((candidate) => candidate.commitment === String(selectedNote.commitment));
    if (!note) throw codedError('TRANSFER_NOTES_CHANGED', 'selected note is no longer spendable');
    if (typeof note.ownerPk !== 'string') {
      throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned note has no owner');
    }
    const ref = await keys.find(note);
    if (!ref) throw codedError('TRANSFER_NOTES_CHANGED', 'the scanned note key does not match its owner');
    return { note, spendSecret: await spendSecretFor(ref, derived) };
  }));
  if (unspentProof !== 'later') {
    await requireUnspentNotes(resolved.map((input) => input.note), undefined, unspentProof.onNode);
  }
  return resolved;
}
