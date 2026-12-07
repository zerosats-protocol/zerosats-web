import { codedError } from './node-transaction-shared';

// The confirmation dialog quotes the burn from the price the market page polled (/market/price); the builder uses
// the status view's current price. When they differ the user confirmed a different burn, so nothing is signed.
export function requireConfirmedListingBurn(burnsAtomic: unknown, confirmedBurnAtomic: bigint): void {
  if (!Array.isArray(burnsAtomic)) throw codedError('PRICE_CHANGED', 'the LIST builder returned no burn amounts');
  let builderBurnAtomic = 0n;
  for (const burn of burnsAtomic) {
    if (typeof burn !== 'string' && typeof burn !== 'bigint' && typeof burn !== 'number') {
      throw codedError('PRICE_CHANGED', 'the LIST builder returned an invalid burn amount');
    }
    const value = BigInt(burn);
    if (value < 0n) throw codedError('PRICE_CHANGED', 'the LIST builder returned a negative burn amount');
    builderBurnAtomic += value;
  }
  if (builderBurnAtomic !== confirmedBurnAtomic) {
    throw codedError('PRICE_CHANGED', 'the market price changed after the listing was confirmed');
  }
}
