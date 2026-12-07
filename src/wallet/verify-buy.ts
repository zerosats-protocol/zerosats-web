// Checks the node data a BUY is built from, and the outputs it is about to sign, before the wallet is asked to sign.
// A BUY that consensus rejects forfeits the buyer's BTC, so any doubt stops the purchase before a signature is
// requested. This module loads only when a BUY is about to be signed, so it stays out of the first screen.
//
// Stages: (1) local checks on the status view the BUY would be built from; (2) state proofs for every selected lot,
// verified and matched against the root the configured nodes agree on, from which the BUY inputs are rebuilt;
// (3) the consensus BUY check on the exact outputs. Stages 2 and 3 run through BuyProofDeps, which the validator's
// verifyStateProof and BUY validation exports plug into (see verify-buy-deps.ts); without deps only stage 1 runs.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { codedError } from './node-transaction-shared';
import { runLocalChecks } from './verify-buy-local';
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import {
  BUY_DATA_RETRY_LATER, BUY_DATA_UNVERIFIED, BUY_LOT_UNAVAILABLE, BUY_LOT_UPGRADE_EXPIRED, failedProof,
  findBuyableLot, findListing, isRecord, lowercaseHex, unverified, type BuySelection, type RecordValue,
} from './verify-buy-shared';

export { BUY_DATA_RETRY_LATER, BUY_DATA_UNVERIFIED, BUY_LOT_UNAVAILABLE };
export type { BuySelection };

// The validator's verified state proof (consensus/browser verifyStateProof, ok: true): values decoded, BigInt kept.
export interface VerifiedProof {
  ok: true;
  height: number;
  blockHash: string;
  stateRoot: string;
  items: ReadonlyArray<{ group: string; key?: unknown; present?: boolean; value?: unknown; content?: unknown }>;
}
export type ProofVerdict = VerifiedProof | { ok: false; code: string };

export interface AgreedTip {
  height: number;
  blockHash: string | null;
  stateRoot: string;
}

// The statusView parts rebuilt from proven leaves (consensus/browser provenLeavesToBuyView).
export interface ProvenBuyView {
  height: number;
  blockHash: string;
  stateRoot: string;
  market: { listings: Array<Record<string, unknown>> };
  referrers: Map<string, Record<string, unknown>>;
  referralBindings: Map<string, unknown>;
}

// The lots a BUY takes, the script that funds its carrier commit and the referrer the buyer names.
export interface BuyCoverage {
  lots: readonly BuySelection[];
  payerScriptHex: string;
  referrerPk?: string;
}

export interface BuyProofDeps {
  // How many nodes can be asked. A node whose proof is unusable is skipped for the next one.
  nodeCount: number;
  // One node's /buy-proof answer for a lot; throws the node's error code (NODE_SYNCING, STATE_PROOF_*).
  fetchBuyProof(
    args: BuySelection & { nodeIndex: number; payerScriptHex: string; referrerPk?: string },
  ): Promise<unknown>;
  verifyStateProof(response: unknown): ProofVerdict;
  // The (height, blockHash, stateRoot) the configured nodes agree on, by the wallet's existing agreement rule.
  agreedTip(): Promise<AgreedTip>;
  // Throws BUY_PROOF_INCOMPLETE unless the proof covers every lot, listing, binding and referrer of the coverage.
  provenLeavesToBuyView(verified: VerifiedProof, coverage: BuyCoverage): ProvenBuyView;
  buyValidationContextFromProof(
    verified: VerifiedProof, options: BuyCoverage & { inclusionHeight: number },
  ): { listings: unknown; referralContext: unknown };
  validateMultiListingBuyPayment(options: {
    payload: unknown; tx: unknown; listings: unknown; config: unknown; referralContext: unknown;
  }): { valid: boolean; reason?: string };
  // The wallet's own market config (never the node's).
  config: unknown;
}

export interface VerifyBuyInput {
  network: ZsatNetwork;
  selection: readonly BuySelection[];
  // The status view the BUY would be built from (listings as a list, as the node sent them).
  builtFrom: RecordValue;
  // The latest status view that at least two thirds of the nodes agree on, fetched just before signing.
  fetchLatestAgreedView: () => Promise<RecordValue>;
  // The script of the output that funds the BUY's carrier: the referral binding is looked up under it.
  payerScriptHex: string;
  // The owner key of the referral code the buyer typed, when there is one.
  referrerPk?: string;
  deps?: BuyProofDeps | null;
  // When true, a missing deps object blocks the BUY instead of skipping the proof stages (no silent stage-1-only path).
  requireProofDeps?: boolean;
}

function sameKey(key: unknown, expected: readonly (string | number)[]): boolean {
  return Array.isArray(key) && key.length === expected.length
    && expected.every((part, index) => String(key[index]) === String(part));
}

// A verified proof is the chain's own answer: a lot that is absent, sold or cancelled stops the BUY for good, so it is
// reported as such and no other node is asked.
function requireLotsAvailable(items: VerifiedProof['items'], selection: BuySelection): void {
  const key = ['lot', selection.listingTxid.toLowerCase(), selection.lotIndex];
  const leaf = items.find((item) => item.group === 'lots' && sameKey(item.key, key));
  const listing = items.find((item) => item.group === 'lots'
    && sameKey(item.key, ['listing', selection.listingTxid.toLowerCase()]));
  const value = isRecord(leaf?.value) ? leaf.value : null;
  const buyable = value !== null && (value.status === 'open' || value.status === 'upgrade_expired');
  if (leaf?.present === false || listing?.present === false || (leaf?.present === true && !buyable)) {
    throw codedError(BUY_LOT_UNAVAILABLE, `lot ${selection.listingTxid}:${selection.lotIndex} is not buyable`);
  }
}

function requireProofItems(items: VerifiedProof['items'], selection: BuySelection): void {
  const leaf = (expected: readonly (string | number)[]) => items.find((item) => item.group === 'lots'
    && item.present === true && sameKey(item.key, expected) && item.value !== null && item.value !== undefined);
  if (!leaf(['listing', selection.listingTxid.toLowerCase()])) {
    unverified(`the proof has no listing leaf for ${selection.listingTxid}`);
  }
  if (!leaf(['lot', selection.listingTxid.toLowerCase(), selection.lotIndex])) {
    unverified(`the proof has no lot leaf for ${selection.listingTxid}:${selection.lotIndex}`);
  }
  if (!items.some((item) => item.group === 'referral-bindings')) unverified('the proof has no referral binding item');
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecordWithCode(error: unknown): error is { code: string } {
  return isRecord(error) && typeof error.code === 'string';
}

// A node that cannot answer (404, network error, unknown error) blocks the BUY; a busy or syncing node asks for a
// retry. The answer's shape is checked by the validator's verifyStateProof.
async function fetchProofOrStop(deps: BuyProofDeps, args: Parameters<BuyProofDeps['fetchBuyProof']>[0]) {
  try {
    return await deps.fetchBuyProof(args);
  } catch (error) {
    // A rate limit or an unavailable service is a reason to wait or ask another node, never to skip the proof; an
    // answer that is not the node's own error body (a proxy's 429, say) is told apart by its HTTP status.
    const status = isRecord(error) && typeof error.status === 'number' ? error.status : 0;
    if (status === 429 || status === 503) return failedProof('STATE_PROOF_RATE_LIMITED');
    return failedProof(isRecordWithCode(error) ? error.code : 'STATE_PROOF_UNAVAILABLE_ENDPOINT');
  }
}

function sameTriple(proof: VerifiedProof, tip: AgreedTip): boolean {
  return proof.height === tip.height && proof.stateRoot === tip.stateRoot
    && tip.blockHash !== null && proof.blockHash.toLowerCase() === tip.blockHash.toLowerCase();
}

const coverageOf = (input: VerifyBuyInput): BuyCoverage => ({
  lots: input.selection, payerScriptHex: input.payerScriptHex,
  ...(input.referrerPk === undefined ? {} : { referrerPk: input.referrerPk }),
});

// One node's proofs for the selected lots, each verified and equal to the tip the nodes agree on. When that node
// moved to a newer block between the reads (only the height differs), everything is fetched once more from it; a
// second mismatch fails.
async function fetchVerifiedProofs(input: VerifyBuyInput, deps: BuyProofDeps, nodeIndex: number) {
  const attempt = async (): Promise<VerifiedProof | 'moved'> => {
    const tip = await deps.agreedTip();
    const proofs: VerifiedProof[] = [];
    for (const selection of input.selection) {
      const raw = await fetchProofOrStop(deps, {
        ...selection, nodeIndex, payerScriptHex: input.payerScriptHex,
        ...(input.referrerPk === undefined ? {} : { referrerPk: input.referrerPk }),
      });
      const verdict = deps.verifyStateProof(raw);
      if (!verdict.ok) return failedProof(verdict.code);
      if (!sameTriple(verdict, tip)) {
        if (verdict.height !== tip.height) return 'moved';
        return unverified('the proof is not for the block the nodes agree on');
      }
      requireLotsAvailable(verdict.items, selection);
      requireProofItems(verdict.items, selection);
      proofs.push(verdict);
    }
    // All proofs share one (height, blockHash, stateRoot), so their items belong to one state and merge into one.
    return { ...proofs[0], items: proofs.flatMap((proof) => proof.items) };
  };
  const first = await attempt();
  if (first !== 'moved') return first;
  const second = await attempt();
  return second === 'moved' ? unverified('the proof height differs from the agreed height') : second;
}

// A node whose answer is unusable (unavailable, forged, or not covering the BUY: BUY_PROOF_INCOMPLETE) is skipped
// for the next node. Only a node's own verified, complete proof is ever used; when every node fails the purchase
// stops, as "try again shortly" when each of them was only busy or syncing and as unverified otherwise.
async function proveFromAnyNode(input: VerifyBuyInput, deps: BuyProofDeps) {
  const failures: unknown[] = [];
  for (let nodeIndex = 0; nodeIndex < deps.nodeCount; nodeIndex += 1) {
    try {
      const proof = await fetchVerifiedProofs(input, deps, nodeIndex);
      let view: ProvenBuyView;
      try {
        view = deps.provenLeavesToBuyView(proof, coverageOf(input));
      } catch (error) {
        // A1: the proof shows a lot a rule upgrade expired; that is the answer, not a gap in the proof.
        if (isRecordWithCode(error) && error.code === BUY_LOT_UPGRADE_EXPIRED) throw error;
        return unverified(`the proof does not cover this BUY: ${errorText(error)}`);
      }
      checkProvenRows(view, input);
      return { proof, view };
    } catch (error) {
      if (isRecordWithCode(error) && [BUY_LOT_UNAVAILABLE, BUY_LOT_UPGRADE_EXPIRED].includes(error.code)) throw error;
      failures.push(error);
    }
  }
  const everyNodeBusy = failures.length > 0
    && failures.every((error) => isRecordWithCode(error) && error.code === BUY_DATA_RETRY_LATER);
  if (everyNodeBusy) throw failures[0];
  return unverified('no node could give a complete, verified proof for this BUY');
}

// The proven lot must be buyable and its node payout must be consistent with the proven assignment.
function checkProvenRows(view: ProvenBuyView, input: VerifyBuyInput): void {
  for (const { listingTxid, lotIndex } of input.selection) {
    const listing = findListing({ market: { listings: view.market.listings } }, listingTxid);
    findBuyableLot(listing, lotIndex);
    if (lowercaseHex(listing.nodePayoutScriptHex) === '') {
      unverified(`listing ${listingTxid} has no node payout script`);
    }
    if ((listing.assignedStakeTxid ?? null) === null) {
      const noReferrerScript = protocolDestinations(input.network).noReferrerPayoutScriptHex;
      if (noReferrerScript === null || lowercaseHex(listing.nodePayoutScriptHex) !== noReferrerScript.toLowerCase()) {
        unverified(`listing ${listingTxid} has no assigned node but pays a script other than the no-referrer one`);
      }
    }
  }
}

export interface ProvenBuy {
  // The status view the BUY must be built from: proven rows over the agreed view.
  statusView: RecordValue;
  proof: VerifiedProof | null;
  view: ProvenBuyView | null;
}

// Before the BUY is built. With the proof deps: proofs for every lot, matched against the agreed tip, and the BUY
// inputs rebuilt from the proven leaves only. Without them (REQUIRE_BUY_PROOF_DEPS off) only the local checks run.
export async function proveBuyInputs(input: VerifyBuyInput): Promise<ProvenBuy> {
  if (input.selection.length === 0) unverified('no lots are selected');
  if (!input.deps) {
    if (input.requireProofDeps) unverified('the proof checks are required but not available');
    await runLocalChecks(input);
    return { statusView: input.builtFrom, proof: null, view: null };
  }
  const { proof, view } = await proveFromAnyNode(input, input.deps);
  const market = isRecord(input.builtFrom.market) ? input.builtFrom.market : {};
  return {
    statusView: {
      ...input.builtFrom, height: view.height, blockHash: view.blockHash, stateRoot: view.stateRoot,
      market: { ...market, listings: view.market.listings },
      referrers: view.referrers, referralBindings: view.referralBindings,
    },
    proof, view,
  };
}

// After the BUY is built, before it is signed: consensus must accept the exact outputs about to be signed, judged
// against the proven leaves only.
export async function verifyBuyOutputs(
  proven: ProvenBuy,
  draft: { decodedPayload?: unknown; outputCheck?: unknown },
  deps: BuyProofDeps | null | undefined,
  options: BuyCoverage & { requireProofDeps?: boolean },
): Promise<void> {
  if (!deps || proven.proof === null) {
    if (options.requireProofDeps) unverified('the consensus check is required but not available');
    return;
  }
  if (!draft.decodedPayload || !draft.outputCheck) unverified('the BUY draft carries no payload or outputs to check');
  try {
    const context = deps.buyValidationContextFromProof(proven.proof, {
      lots: options.lots, payerScriptHex: options.payerScriptHex, inclusionHeight: proven.proof.height + 1,
      ...(options.referrerPk === undefined ? {} : { referrerPk: options.referrerPk }),
    });
    const verdict = deps.validateMultiListingBuyPayment({
      payload: draft.decodedPayload, tx: { outputs: draft.outputCheck }, listings: context.listings,
      config: deps.config, referralContext: context.referralContext,
    });
    if (!verdict.valid) unverified(`consensus would reject the BUY outputs: ${verdict.reason ?? 'no reason given'}`);
  } catch (error) {
    if (isRecordWithCode(error) && error.code === BUY_DATA_UNVERIFIED) throw error;
    unverified(`the BUY outputs could not be checked: ${errorText(error)}`);
  }
}

// The wallet is asked to sign only after verification has passed; a failure never reaches the sign call.
export async function signOnlyAfterVerification<T>(verify: () => Promise<void>, sign: () => Promise<T>): Promise<T> {
  await verify();
  return await sign();
}
