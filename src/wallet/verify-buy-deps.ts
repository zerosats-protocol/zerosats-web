import {
  buyValidationContextFromProof, provenLeavesToBuyView, validateMultiListingBuyPayment, verifyStateProof,
} from 'zerosats-validator/consensus/browser';
import networkParams from 'virtual:zsat-network-params';
import type { NodeApiClient } from '../api/node-client';
import { agreedRawStatusView } from './tx-backend';
import type { AgreedTip, BuyProofDeps } from './verify-buy';

type Deps = BuyProofDeps;

// Once true, a missing endpoint, missing deps or an unknown answer blocks the BUY: there is no silent path that
// skips the proof checks. It is true because the validator's proof exports and the node's /buy-proof are in use.
export const REQUIRE_BUY_PROOF_DEPS = true;

export async function agreedTip(clients: readonly NodeApiClient[]): Promise<AgreedTip> {
  const raw = await agreedRawStatusView(clients) as unknown as {
    height: number; stateRoot: string; blockHash?: unknown;
  };
  return {
    height: raw.height, stateRoot: raw.stateRoot,
    blockHash: typeof raw.blockHash === 'string' ? raw.blockHash : null,
  };
}

// The proof dependencies: the node's /buy-proof (tried node by node until one answers), the validator's verifier
// and BUY rules, and this wallet's own market config.
export function createBuyProofDeps(clients: readonly NodeApiClient[]): BuyProofDeps | null {
  if (!networkParams || clients.length === 0) return null;
  return {
    nodeCount: clients.length,
    // The node at nodeIndex alone: a skipped node is the caller's decision, so there is no hidden retry loop here
    // (the proof endpoints are rate limited to 60 requests a minute per connection).
    async fetchBuyProof({ nodeIndex, listingTxid, lotIndex, payerScriptHex, referrerPk }) {
      return await clients[nodeIndex].buyProof(listingTxid.toLowerCase(), lotIndex, payerScriptHex, referrerPk);
    },
    verifyStateProof: verifyStateProof as Deps['verifyStateProof'],
    agreedTip: () => agreedTip(clients),
    provenLeavesToBuyView: provenLeavesToBuyView as unknown as Deps['provenLeavesToBuyView'],
    buyValidationContextFromProof: buyValidationContextFromProof as unknown as Deps['buyValidationContextFromProof'],
    validateMultiListingBuyPayment: validateMultiListingBuyPayment as unknown as Deps['validateMultiListingBuyPayment'],
    config: networkParams.config,
  };
}
