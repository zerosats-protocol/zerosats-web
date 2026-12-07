// statusView for the browser builders (validator 08w ①): chain state from a node's /status-view (or the regtest dev
// server, which serves the same raw form), config and verification keys from this wallet's own parameters.
import networkParams from 'virtual:zsat-network-params';
import { buildStatusView, verifyStatusViewAgainstParams } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

export type StatusViewRaw = Parameters<typeof buildStatusView>[0];

export function walletStatusView(raw: StatusViewRaw, network: ZsatNetwork): Record<string, unknown> {
  if (!networkParams) throw new Error(`transactions are not available on ${network} yet`);
  const view = buildStatusView(raw, { network, config: networkParams.config, proofKeys: networkParams.proofKeys });
  verifyStatusViewAgainstParams(view, network);
  return view;
}
