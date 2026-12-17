// The MINT referral mode (validator 5dad9c4d3, design DESIGN-MINT-REFERRAL-BTC-20261207): "zsat-note-v1" pays a
// referrer a ZSAT note (signet, and regtest by default); "btc-10pct" pays the referrer 10% of the MINT payment in BTC
// and gives each share's 10,000 ZSAT to the buyer (mainnet, and regtest when its nodes select it). Signet and mainnet
// fix their mode; only regtest may run either, so there the nodes' views say which one (mint.referralMode).
import {
  MINT_ECONOMICS_BY_REFERRAL_MODE,
  MINT_REFERRAL_MODES,
  type MintReferralMode,
  type ZsatNetwork,
} from 'zerosats-validator/consensus/params';
import { MINT_PARAMETERS_BY_NETWORK } from '../node/network-kind';

export type { MintReferralMode };
export const BTC_10PCT = MINT_REFERRAL_MODES.BTC_10PCT;

type ModeParameters = { mintReferralMode: MintReferralMode; mintReferralModeSelectable: boolean };
const modeParameters = (network: ZsatNetwork) => MINT_PARAMETERS_BY_NETWORK[network] as unknown as ModeParameters;

// The mode a network runs when its nodes do not say (nodes before validator 5dad9c4d3 report no mode).
export function networkMintReferralMode(network: ZsatNetwork): MintReferralMode {
  return modeParameters(network).mintReferralMode;
}

export function allowedMintReferralModes(network: ZsatNetwork): MintReferralMode[] {
  return modeParameters(network).mintReferralModeSelectable
    ? Object.values(MINT_REFERRAL_MODES)
    : [networkMintReferralMode(network)];
}

// The mode a mint view (status view mint, /mint/stage) follows. A view without the field follows the network's own
// mode; a mode this network cannot run gives null, which callers treat as a node that does not match the protocol.
export function mintReferralModeOf(view: unknown, network: ZsatNetwork): MintReferralMode | null {
  const reported = view !== null && typeof view === 'object' ? (view as { referralMode?: unknown }).referralMode : null;
  if (reported === undefined || reported === null) return networkMintReferralMode(network);
  return allowedMintReferralModes(network).find((mode) => mode === reported) ?? null;
}

export function mintEconomics(mode: MintReferralMode) {
  return MINT_ECONOMICS_BY_REFERRAL_MODE[mode];
}

export const isBtcReferralMode = (mode: MintReferralMode | null): boolean => mode === BTC_10PCT;

// What a page shows of the MINT rule the nodes report (snapshot.mintReferralMode): a share gives the buyer 9,000 ZSAT
// and a referral 1,000 ZSAT under "zsat-note-v1", the buyer 10,000 ZSAT and a referral 10% of the payment in BTC under
// "btc-10pct". A mode this network does not run (null) is refused when the MINT is built; until then the page shows
// the network's own.
export function shownMintRule(reported: MintReferralMode | null | undefined, network: ZsatNetwork) {
  const mode = reported ?? networkMintReferralMode(network);
  return { mode, btc: isBtcReferralMode(mode), zsatPerShare: mintEconomics(mode).zsatPerShare };
}
