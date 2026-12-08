import {
  ATOMIC_PER_ZSAT,
  MAX_LISTING_BURN_BPS,
  MAX_VOUCHERS_PER_BUY,
  MAX_PRICE_DOWN_TICKS_PER_WINDOW,
  MIN_LOT_PRICE_SATS,
  PRICE_DOWN_WINDOW_BLOCKS,
  REFERRAL_REWARD_ATOMIC_PER_SHARE,
  VOUCHER_FEE_COVER_SATS,
  VOUCHER_SETTLEMENT_NODE_FEE_SATS,
  VOUCHER_SETTLEMENT_PERIOD_BLOCKS,
} from 'zerosats-validator/consensus/params';
import { mintEconomics, networkMintReferralMode } from '../mint/referral-mode';
import { ACTIVE_NETWORK } from '../node/network';
import { marketParameters, mintParameters, mintTotalSupplyAtomic } from '../node/network-params';

// The ZSAT a share gives its buyer on this build's network: 9,000 under "zsat-note-v1", 10,000 under "btc-10pct".
export const ZSAT_PER_SHARE = mintEconomics(networkMintReferralMode(ACTIVE_NETWORK)).zsatPerShare;

export const TOTAL_SUPPLY_ZSAT = formatAtomicAsZsat(mintTotalSupplyAtomic());
export const MIN_STAKE_ZSAT = marketParameters().minimumStakeAtomic / ATOMIC_PER_ZSAT;
export const REFERRAL_REWARD_ZSAT_PER_SHARE = formatAtomicAsZsat(REFERRAL_REWARD_ATOMIC_PER_SHARE);
export const MINT_STAGE_COUNT = mintParameters().stageUnitPricesSatsPerZsat.length;
export const MINT_STAGE_SHARES = mintParameters().stageShares;
// The lowest whole price in sats/ZSAT at which one share is worth MIN_LOT_PRICE_SATS and can be listed as one lot
// (12 for 9,000 ZSAT and 100,000 sats: 9,000 x 11 = 99,000 sats falls short; 10 for 10,000 ZSAT). Docs 8.7
// "Minimum lot".
export const ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT = (MIN_LOT_PRICE_SATS + ZSAT_PER_SHARE - 1n) / ZSAT_PER_SHARE;
export const DOCUMENT_CONSTANTS = Object.freeze({
  TOTAL_SUPPLY_ZSAT,
  ZSAT_PER_SHARE,
  REFERRAL_REWARD_ZSAT_PER_SHARE,
  MINT_STAGE_COUNT,
  MINT_STAGE_SHARES,
  ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT,
  MIN_STAKE_ZSAT,
  MAX_VOUCHERS_PER_BUY,
  VOUCHER_FEE_COVER_SATS,
  VOUCHER_SETTLEMENT_PERIOD_BLOCKS,
  VOUCHER_SETTLEMENT_NODE_FEE_SATS,
  MAX_LISTING_BURN_BPS,
  PRICE_DOWN_WINDOW_BLOCKS,
  MAX_PRICE_DOWN_TICKS_PER_WINDOW,
});

function formatAtomicAsZsat(amountAtomic: bigint): string {
  const decimalPlaces = ATOMIC_PER_ZSAT.toString().length - 1;
  const wholeZsat = amountAtomic / ATOMIC_PER_ZSAT;
  const fractionalAtomic = amountAtomic % ATOMIC_PER_ZSAT;
  const fractionalDigits = fractionalAtomic.toString().padStart(decimalPlaces, '0').replace(/0+$/u, '');
  return fractionalDigits === '' ? wholeZsat.toString() : `${wholeZsat}.${fractionalDigits}`;
}
