// statusView for the browser builders (validator 08w ①): chain state from a node's /status-view (or the regtest dev
// server, which serves the same raw form), config and verification keys from this wallet's own parameters.
import networkParams from 'virtual:zsat-network-params';
import { buildStatusView, verifyStatusViewAgainstParams } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { mintEconomics, mintReferralModeOf, networkMintReferralMode } from '../mint/referral-mode';

export type StatusViewRaw = Parameters<typeof buildStatusView>[0];
type Config = { mint: Record<string, unknown>; referral?: Record<string, unknown> } & Record<string, unknown>;

// Regtest runs either MINT referral mode, as its nodes select (mint.referralMode); the page already follows the mode
// they report. The builders' config follows it too, with that mode's share values (the four the validator's strict
// config check requires, as in its btc fixture): with the build's own regtest config the validator's MINT builder
// refused a "btc-10pct" view (E2E regtest-nodes-btc, 12-08). Signet and mainnet fix their mode, so their config stays
// and the builder refuses a view in another mode.
export function builderConfig<T extends Config>(config: T, raw: unknown, network: ZsatNetwork): T {
  const view = raw !== null && typeof raw === 'object' ? (raw as { mint?: unknown }).mint : undefined;
  const reported = view === undefined ? null : mintReferralModeOf(view, network);
  const configured = (config.mint.referral_mode as string | undefined) ?? networkMintReferralMode(network);
  if (network !== 'regtest' || reported === null || reported === configured) return config;
  const economics = mintEconomics(reported);
  return {
    ...config,
    mint: { ...config.mint, referral_mode: reported, zsat_atomic_per_share: Number(economics.atomicPerShare),
      sats_per_share: Number(economics.baseSatsPerShare) },
    referral: { ...config.referral, reward_atomic_zsat_per_share: Number(economics.referralRewardAtomicPerShare) },
  };
}

export function walletStatusView(raw: StatusViewRaw, network: ZsatNetwork): Record<string, unknown> {
  if (!networkParams) throw new Error(`transactions are not available on ${network} yet`);
  const config = builderConfig(networkParams.config as Config, raw, network);
  const view = buildStatusView(raw, { network, config, proofKeys: networkParams.proofKeys });
  verifyStatusViewAgainstParams(view, network);
  return view;
}
