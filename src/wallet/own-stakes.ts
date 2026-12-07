// Which staked nodes belong to this wallet: the validator's isOwnStake checks that a stake's unstake refund key derives
// from this wallet's seed.
import { loadWalletBrowser } from './wallet-browser-loader';
import { getUsedViewKeyIndexes } from './view-key-indexes';
import {
  readManualStakeWindows, readStakeScanHint, rememberManualStakeWindow, rememberStakeScanHint,
} from './stake-scan-hint';
import { ACTIVE_NETWORK } from '../node/network';

// A STAKE's refund key index comes from the wallet's shared view-key counter, which every transfer and listing also
// advances, so it can lie well past the validator's default window of 1…20 (design 5-节点密钥钱包派生设计 §14 review
// items 4 and 5). Indexes are tried in windows of the validator's refund scan range (MAX_REFUND_KEY_SCAN_RANGE, which
// its browser bundle exports from 4c4694322; this page kept a copy of it before), and the scan
// ends once that many indexes past the last used one held no stake. Used: a window where a stake was recognized, the
// view-key indexes this browser recorded (the note scan records the ones it finds), and the local hint.
// Upper bound of the scan whatever the local records say, as the design's node-key scan (§4.1: 0…999).
export const MAX_REFUND_KEY_SCAN_INDEX = 1_000;
// B4 (Fable review 2026-11-25): a stake past that bound is found by its STAKE txid, searching that one stake up to
// this index.
export const MAX_MANUAL_REFUND_KEY_SCAN_INDEX = 10_000;
// B5: the ids the page puts into a copyable command line and the signature check: lowercase hex, 32 bytes.
const HEX_32_BYTES = /^[0-9a-f]{64}$/;

export type OwnStake = {
  stakeTxid: string;
  nodeSignPk: string;
  // The stake's ZSAT in atomic units as its record states it, which an UNSTAKE returns; null when it states none.
  stakeAtomic: string | null;
  unstakeRequestedHeight: number | null;
  unlockHeight: number | null;
};

export function unstakeStatus(stake: OwnStake, currentHeight: number):
{ message: 'node.unstaking'; height: number } | { message: 'node.unstaked' } | null {
  if (stake.unstakeRequestedHeight === null) return null;
  if (stake.unlockHeight !== null && currentHeight >= stake.unlockHeight) return { message: 'node.unstaked' };
  return { message: 'node.unstaking', height: stake.unlockHeight ?? stake.unstakeRequestedHeight };
}

// B3 (Fable review 2026-11-25): the page acted on the oldest own stake, so a wallet with an older stake already
// unstaked and a new one could not unstake the new one. The stake the page manages is the first one no unstake was
// requested for; with none, the first still unlocking, so its status shows; else the first. A stake the user found by
// its txid (preferredTxid) is the one managed while it is the wallet's (N5, Fable re-review 2026-11-25).
export function stakeToManage(owned: readonly OwnStake[], currentHeight: number, preferredTxid?: string)
  : OwnStake | null {
  return owned.find((stake) => stake.stakeTxid === preferredTxid)
    ?? owned.find((stake) => stake.unstakeRequestedHeight === null)
    ?? owned.find((stake) => unstakeStatus(stake, currentHeight)?.message !== 'node.unstaked')
    ?? owned[0] ?? null;
}

// The stakes the page's count and total include: every own stake but those whose unstake has completed (B3).
export function stakesStillHeld(owned: readonly OwnStake[], currentHeight: number): OwnStake[] {
  return owned.filter((stake) => unstakeStatus(stake, currentHeight)?.message !== 'node.unstaked');
}

export async function findOwnStakes(
  stakes: readonly Record<string, unknown>[], seedHex: string | undefined, ownerPk?: string,
): Promise<OwnStake[]> {
  if (!seedHex) return [];
  const candidates = stakeCandidates(stakes);
  const lastKnownUsed = ownerPk ? await lastKnownUsedIndex(ownerPk) : 0;
  const { recognized, lastMatchedIndex } = await scanRefundWindows(candidates, seedHex, lastKnownUsed);
  if (ownerPk && lastMatchedIndex > lastKnownUsed) {
    await rememberStakeScanHint(ACTIVE_NETWORK, ownerPk, lastMatchedIndex);
  }
  if (ownerPk) await checkManualWindows(candidates, recognized, seedHex, ownerPk);
  return candidates.filter((stake) => recognized.has(stake)).map(ownStakeOf);
}

// B4: one stake, by its STAKE txid, searched in every window up to MAX_MANUAL_REFUND_KEY_SCAN_INDEX. Remembered when
// found, so the regular scan checks its window from then on. null: no such stake, or not this wallet's.
export async function findOwnStakeByTxid(
  stakes: readonly Record<string, unknown>[], stakeTxid: string, seedHex: string, ownerPk: string,
): Promise<OwnStake | null> {
  const stake = stakeCandidates(stakes).find((candidate) => candidate.stakeTxid === stakeTxid.trim().toLowerCase());
  if (!stake) return null;
  const { isOwnStake, MAX_REFUND_KEY_SCAN_RANGE: range } = await loadWalletBrowser();
  for (let first = 1; first <= MAX_MANUAL_REFUND_KEY_SCAN_INDEX; first += range) {
    // N4 (Fable re-review 2026-11-25): 500 windows take over a second; every 25 the page gets to paint and respond.
    if ((first - 1) % (range * YIELD_EVERY_WINDOWS) === 0) await yieldToPage();
    const keys = { seedHex, firstRefundKeyIndex: first, lastRefundKeyIndex: first + range - 1 };
    if (await isOwnStake(stake as { unstakeRefundPk?: string }, keys)) {
      await rememberManualStakeWindow(ACTIVE_NETWORK, ownerPk, { stakeTxid: stake.stakeTxid as string,
        firstRefundKeyIndex: first });
      return ownStakeOf(stake);
    }
  }
  return null;
}

const YIELD_EVERY_WINDOWS = 25;
const yieldToPage = () => new Promise<void>((resolve) => {
  setTimeout(resolve, 0);
});

function stakeCandidates(stakes: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return stakes.filter((stake) => typeof stake.stakeTxid === 'string' && HEX_32_BYTES.test(stake.stakeTxid)
    && typeof stake.nodeSignPk === 'string' && HEX_32_BYTES.test(stake.nodeSignPk));
}

async function checkManualWindows(
  candidates: readonly Record<string, unknown>[], recognized: Set<Record<string, unknown>>, seedHex: string,
  ownerPk: string,
): Promise<void> {
  const { isOwnStake, MAX_REFUND_KEY_SCAN_RANGE: range } = await loadWalletBrowser();
  for (const { stakeTxid, firstRefundKeyIndex: first } of await readManualStakeWindows(ACTIVE_NETWORK, ownerPk)) {
    const stake = candidates.find((candidate) => candidate.stakeTxid === stakeTxid);
    if (!stake || recognized.has(stake)) continue;
    const keys = { seedHex, firstRefundKeyIndex: first, lastRefundKeyIndex: first + range - 1 };
    if (await isOwnStake(stake as { unstakeRefundPk?: string }, keys)) recognized.add(stake);
  }
}

async function lastKnownUsedIndex(ownerPk: string): Promise<number> {
  const usedViewKeyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk });
  const hint = await readStakeScanHint(ACTIVE_NETWORK, ownerPk, MAX_REFUND_KEY_SCAN_INDEX);
  return Math.min(MAX_REFUND_KEY_SCAN_INDEX, Math.max(hint, ...usedViewKeyIndexes));
}

// isOwnStake answers per window, not per index, so a window that recognized a stake counts as used up to its end.
async function scanRefundWindows(
  candidates: readonly Record<string, unknown>[], seedHex: string, lastKnownUsed: number,
): Promise<{ recognized: Set<Record<string, unknown>>; lastMatchedIndex: number }> {
  const { isOwnStake, MAX_REFUND_KEY_SCAN_RANGE: range } = await loadWalletBrowser();
  const recognized = new Set<Record<string, unknown>>();
  let lastMatchedIndex = 0;
  for (let first = 1; first <= MAX_REFUND_KEY_SCAN_INDEX && recognized.size < candidates.length;
    first += range) {
    const last = first + range - 1;
    for (const stake of candidates) {
      if (recognized.has(stake)) continue;
      const keys = { seedHex, firstRefundKeyIndex: first, lastRefundKeyIndex: last };
      if (await isOwnStake(stake as { unstakeRefundPk?: string }, keys)) {
        recognized.add(stake);
        lastMatchedIndex = last;
      }
    }
    if (last >= Math.max(lastKnownUsed, lastMatchedIndex) + range) break;
  }
  return { recognized, lastMatchedIndex };
}

function ownStakeOf(stake: Record<string, unknown>): OwnStake {
  const requestedHeight = stake.unstakeRequestedHeight;
  const unlockHeight = stake.unlockHeight;
  return {
    stakeTxid: stake.stakeTxid as string,
    nodeSignPk: stake.nodeSignPk as string,
    stakeAtomic: typeof stake.stakeAtomic === 'string' && /^[1-9][0-9]*$/.test(stake.stakeAtomic)
      ? stake.stakeAtomic : null,
    unstakeRequestedHeight: Number.isSafeInteger(requestedHeight) ? requestedHeight as number : null,
    unlockHeight: Number.isSafeInteger(unlockHeight) ? unlockHeight as number : null,
  };
}
