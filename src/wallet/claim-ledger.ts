import { type AtomicZsat, sumAtomicZsat, wholeZsatToAtomic } from '../market/atomic-zsat';
import type { NetworkStage } from '../node/snapshot-types';
import { ATOMIC_PER_ZSAT, MAX_MINT_SHARES_PER_TX, ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';

export const MAX_MINT_UNITS = MAX_MINT_SHARES_PER_TX;

export interface ClaimLedger {
  pending: bigint;
  available: bigint;
  records: Array<{ id: string; amountAtomic: AtomicZsat }>;
}

export function replaceDemoLedger(ledger: ClaimLedger): void {
  pendingZsat = ledger.pending;
  availableZsat = ledger.available;
  pendingRecords.splice(0, pendingRecords.length, ...ledger.records.map((record) => ({ ...record })));
  nextRecordId = pendingRecords.length + 1;
}

let pendingZsat = 0n;
let availableZsat = 0n;
let nextRecordId = 1;
const pendingRecords: Array<{ id: string; amountAtomic: AtomicZsat }> = [];

export function getClaimLedger(): ClaimLedger {
  return {
    pending: pendingZsat,
    available: availableZsat,
    records: pendingRecords.map((record) => ({ ...record })),
  };
}

export function recordDemoMint(requestedUnits: bigint): bigint {
  const maximumUnits = BigInt(MAX_MINT_UNITS);
  const unitCount = requestedUnits < 0n
    ? 0n
    : requestedUnits > maximumUnits
      ? maximumUnits
      : requestedUnits;
  const amountZsat = unitCount * ZSAT_PER_SHARE;
  pendingZsat += amountZsat;
  if (amountZsat > 0n) {
    pendingRecords.push({ id: `demo-claim-${nextRecordId}`, amountAtomic: wholeZsatToAtomic(amountZsat) });
    nextRecordId += 1;
  }
  return amountZsat;
}

export function setDemoAvailableBalance(amountZsat: bigint): void {
  if (amountZsat < 0n) return;
  availableZsat = amountZsat;
}

export function spendDemoBalance(amountZsat: bigint): boolean {
  if (amountZsat < 0n || amountZsat > availableZsat) return false;
  availableZsat -= amountZsat;
  return true;
}

export function creditDemoBalance(amountZsat: bigint): void {
  if (amountZsat < 0n) return;
  availableZsat += amountZsat;
}

export function completeDemoClaim(stage: NetworkStage, recordIds?: string[]): {
  claimed: bigint;
  pending: bigint;
  available: bigint;
} {
  if (stage === 'mint') return { claimed: 0n, pending: pendingZsat, available: availableZsat };
  const selectedIds = recordIds ? new Set(recordIds) : null;
  const claimedRecords = pendingRecords.filter((record) => (
    selectedIds === null || selectedIds.has(record.id)
  ));
  const claimed = sumAtomicZsat(claimedRecords) / ATOMIC_PER_ZSAT;
  availableZsat += claimed;
  pendingZsat -= claimed;
  for (let index = pendingRecords.length - 1; index >= 0; index -= 1) {
    if (selectedIds === null || selectedIds.has(pendingRecords[index].id)) {
      pendingRecords.splice(index, 1);
    }
  }
  return { claimed, pending: pendingZsat, available: availableZsat };
}

export function resetDemoLedger(): void {
  pendingZsat = 0n;
  availableZsat = 0n;
  pendingRecords.length = 0;
  nextRecordId = 1;
}
