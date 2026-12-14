import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';

declare const atomicUnit: unique symbol;

// A ZSAT amount in its smallest unit. The type keeps whole ZSAT out of places that hold atomic amounts: a plain bigint
// is not assignable, so each caller says which unit it has.
export type AtomicZsat = bigint & { readonly [atomicUnit]: true };

export function atomicZsat(amountAtomic: bigint): AtomicZsat {
  return amountAtomic as AtomicZsat;
}

export function wholeZsatToAtomic(amountZsat: bigint): AtomicZsat {
  return atomicZsat(amountZsat * ATOMIC_PER_ZSAT);
}

export function sumAtomicZsat(records: ReadonlyArray<{ amountAtomic: AtomicZsat }>): AtomicZsat {
  return atomicZsat(records.reduce((total, record) => total + record.amountAtomic, 0n));
}
