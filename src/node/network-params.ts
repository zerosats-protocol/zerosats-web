// The protocol values that differ per network (validator dabe7b61d: signet runs a short MINT and an early market
// open; mainnet and regtest keep the formal values). Every page reads them here, never from the global constants.
import { getMarketOpenStatus } from 'zerosats-validator/consensus/browser';
import { getMintStageView, quoteMintPayment, unitPriceAtShare } from 'zerosats-validator/mint-pricing';
import {
  ATOMIC_PER_SHARE,
  NETWORK_MARKET_PARAMETERS,
  NETWORK_MINT_PARAMETERS,
  REFERRAL_REWARD_ATOMIC_PER_SHARE,
  type ZsatNetwork,
} from 'zerosats-validator/consensus/params';
import { ACTIVE_NETWORK } from './network';

export function mintParameters(network: ZsatNetwork = ACTIVE_NETWORK) {
  return NETWORK_MINT_PARAMETERS[network];
}

export function mintStartHeight(network: ZsatNetwork = ACTIVE_NETWORK): number | null {
  const mint = NETWORK_MINT_PARAMETERS[network] as typeof NETWORK_MINT_PARAMETERS[ZsatNetwork] & {
    mintStartHeight?: number | null;
  };
  return mint.mintStartHeight === undefined ? null : mint.mintStartHeight;
}

export function marketParameters(network: ZsatNetwork = ACTIVE_NETWORK) {
  return NETWORK_MARKET_PARAMETERS[network];
}

// The only caller of getMarketOpenStatus: it always gets this network's open parameters (tests/network-params.test.ts
// fails if another file calls it).
export function marketOpenStatus(
  record: Parameters<typeof getMarketOpenStatus>[0],
  height: number,
  network: ZsatNetwork = ACTIVE_NETWORK,
) {
  return getMarketOpenStatus(record, height, marketParameters(network));
}

// The mint pricing config of a network: its stage size, stage prices and total shares, always passed explicitly (the
// validator's mint-pricing functions must never fall back to their regtest defaults).
export function mintPricingConfig(network: ZsatNetwork) {
  const mint = mintParameters(network);
  return {
    max_shares: mint.totalShares,
    stage_shares: mint.stageShares,
    stage_unit_prices: mint.stageUnitPricesSatsPerZsat,
  };
}

export function lastMintedSharePrice(soldShares: number, network: ZsatNetwork = ACTIVE_NETWORK): number {
  return unitPriceAtShare(soldShares - 1, mintPricingConfig(network));
}

// The only callers of getMintStageView and quoteMintPayment (tests/network-params.test.ts checks this).
export function mintStageView(soldShares: number, network: ZsatNetwork = ACTIVE_NETWORK) {
  return getMintStageView(soldShares, mintPricingConfig(network));
}

export function mintPaymentQuote(shares: number, soldShares: number, network: ZsatNetwork = ACTIVE_NETWORK) {
  return quoteMintPayment(shares, soldShares, mintPricingConfig(network));
}

// MINT_TOTAL_SUPPLY_ATOMIC is the mainnet/regtest value; the validator exports no per-network total, so this applies
// its formula (shares x (share + referral reward)) to this network's share count (a short schedule on signet).
export function mintTotalSupplyAtomic(network: ZsatNetwork = ACTIVE_NETWORK): bigint {
  return BigInt(mintParameters(network).totalShares) * (ATOMIC_PER_SHARE + REFERRAL_REWARD_ATOMIC_PER_SHARE);
}
