// The protocol values that differ per network (validator dabe7b61d: signet runs a short MINT and an early market
// open; mainnet and regtest keep the formal values). Every page reads them here, never from the global constants.
import { getMarketOpenStatus } from 'zerosats-validator/consensus/browser';
import { getMintStageView, quoteMintPayment, unitPriceAtShare } from 'zerosats-validator/mint-pricing';
import {
  NETWORK_MARKET_PARAMETERS, type NetworkMintParameters, type ZsatNetwork,
} from 'zerosats-validator/consensus/params';
import { mintEconomics, networkMintReferralMode, type MintReferralMode } from '../mint/referral-mode';
import { ACTIVE_NETWORK } from './network';
import { MINT_PARAMETERS_BY_NETWORK } from './network-kind';

export function mintParameters(network: ZsatNetwork = ACTIVE_NETWORK) {
  return MINT_PARAMETERS_BY_NETWORK[network];
}

export function mintStartHeight(network: ZsatNetwork = ACTIVE_NETWORK): number | null {
  const mint = MINT_PARAMETERS_BY_NETWORK[network] as NetworkMintParameters & {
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
// validator's mint-pricing functions must never fall back to their regtest defaults), and the share size of its MINT
// referral mode (9,000 ZSAT to the buyer under "zsat-note-v1", 10,000 under "btc-10pct"; the stage prices per ZSAT are
// the same).
export function mintPricingConfig(network: ZsatNetwork, mode: MintReferralMode = networkMintReferralMode(network)) {
  const mint = mintParameters(network);
  return {
    max_shares: mint.totalShares,
    stage_shares: mint.stageShares,
    stage_unit_prices: mint.stageUnitPricesSatsPerZsat,
    referral_mode: mode,
    zsat_atomic_per_share: mintEconomics(mode).atomicPerShare,
  };
}

export function lastMintedSharePrice(soldShares: number, network: ZsatNetwork = ACTIVE_NETWORK): number {
  return unitPriceAtShare(soldShares - 1, mintPricingConfig(network));
}

// The only callers of getMintStageView and quoteMintPayment (tests/network-params.test.ts checks this).
export function mintStageView(soldShares: number, network: ZsatNetwork = ACTIVE_NETWORK, mode?: MintReferralMode) {
  return getMintStageView(soldShares, mintPricingConfig(network, mode));
}

export function mintPaymentQuote(shares: number, soldShares: number, network: ZsatNetwork = ACTIVE_NETWORK,
  mode?: MintReferralMode) {
  return quoteMintPayment(shares, soldShares, mintPricingConfig(network, mode));
}

// The ZSAT the MINT issues when every share sells: shares x (share + referral reward) of the mode, on this network's
// share count (a short schedule on signet). The referral reward is 0 under "btc-10pct".
export function mintTotalSupplyAtomic(network: ZsatNetwork = ACTIVE_NETWORK,
  mode: MintReferralMode = networkMintReferralMode(network)): bigint {
  const economics = mintEconomics(mode);
  const perShare = economics.atomicPerShare + economics.referralRewardAtomicPerShare;
  return BigInt(mintParameters(network).totalShares) * perShare;
}
