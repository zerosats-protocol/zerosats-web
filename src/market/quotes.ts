import { isTick } from 'zerosats-validator/price-ticks';
import { MIN_LOT_PRICE_SATS } from 'zerosats-validator/consensus/params';
import { MILLI_ZSAT_PER_ZSAT } from './units';
export {
  isTick,
  nextTick,
  prevTick,
  tickDistance,
  lotAmountSats,
} from 'zerosats-validator/price-ticks';

export function minimumLotMilliZsat(
  unitPriceSats: number,
  minimumLotSats = Number(MIN_LOT_PRICE_SATS),
): bigint {
  if (!isTick(unitPriceSats)) {
    throw new RangeError('unit price must be on a tick');
  }
  if (!Number.isSafeInteger(minimumLotSats) || minimumLotSats < 0) {
    throw new RangeError('minimum lot price must be a non-negative safe integer');
  }

  const numerator = BigInt(minimumLotSats) * MILLI_ZSAT_PER_ZSAT;
  return (numerator + BigInt(unitPriceSats) - 1n) / BigInt(unitPriceSats);
}
