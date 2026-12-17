// What every browser-built transaction needs, in one interface for both modes (validator 08w): chain state, fees, the
// wallet's notes and note tree from nodes; funding, the carrier key and signatures from the wallet. Regtest uses the
// same node implementation against a real node next to the dev server, with the dev server as the wallet.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { BUILDER_FEE_TARGET, NodeApiError, type NodeApiClient } from '../api/node-client';
import { findAgreedRoot } from '../api/node-pool';
import { readFeeRates } from '../api/node-fee-rates';
import { readScanPage } from '../api/node-scan-pages';
import { agreedFeeRate, requireConfirmedFeeRate } from '../fees/fee-rate-agreement';
import type { WalletAdapter } from './adapters';
import { signBatch, type SigningAccount, type SigningPlanEntry } from './signing-plan';
import { withoutOtherNetworkAnchors, type FundingUtxo } from './wallet-utxos';
import { walletStatusView, type StatusViewRaw } from './wallet-status-view';
import type { NodeAgreement } from './payload-rule-version';
import { markSent } from './sent-transaction-error';

// A day of blocks: more than any confirmation wait lasts.
const LATE_START_BLOCKS = 144;
// At most this many nodes are compared for the status view's state root.
const STATUS_VIEW_NODES = 3;
const CONFIRMATION_POLL_MS = 2_000;

export type RawView = StatusViewRaw & { height: number; stateRoot: string };

function fundingError(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}

export interface TxBackend {
  readonly network: ZsatNetwork;
  statusView(): Promise<Record<string, unknown>>;
  // Whole sat/vB for the builders, from every node (fee-rate-agreement.ts): refuses when they differ too much, or when
  // the rate rose too much since the user confirmed (TransactionSummary.confirmedFeeRateSatPerVb; undefined when the
  // user pays no network fee). estimated false means no node had an estimate.
  feeRate(confirmedSatPerVb: number | undefined): Promise<{ feeRateSatPerVb: number; estimated: boolean }>;
  fundingUtxos(): Promise<FundingUtxo[]>;
  carrierSigningPubKeyHex(): Promise<string>;
  sign(psbts: readonly string[], plan: readonly SigningPlanEntry[]): Promise<string[]>;
  broadcast(rawTransactions: readonly string[]): Promise<string[]>;
  // Resolves with the confirmation height once the first node's chain contains the transaction.
  awaitConfirmation(txid: string, options?: { timeoutMs?: number; pollMs?: number }): Promise<number>;
}

export type NodeBackendOptions = {
  network: ZsatNetwork;
  // Nodes the pool accepts, first one first (node-data-source.ts); regtest passes its one local node.
  nodes: readonly NodeApiClient[];
  wallet: WalletAdapter;
  account: SigningAccount;
  // Attached to every statusView as statusView.agreement: the validator's LIST, BUY and TRANSFER builders refuse a
  // trade on an agreement that is not tradeable (validator a4fdc41c5).
  agreement?: NodeAgreement;
  // Regtest only: mines a block so a broadcast confirms; real networks wait for miners.
  mineBlock?: () => Promise<void>;
};

// Two thirds of the compared nodes must report the same state root at the same height; a wallet never builds on a
// minority's view.
export async function agreedStatusView(nodes: readonly NodeApiClient[], network: ZsatNetwork) {
  return walletStatusView(await agreedRawStatusView(nodes), network);
}

// The agreed node's status view as the node sent it (lists, not Maps), for validator helpers that read raw views.
// The two thirds must also report the same rule version and quiet period: every builder takes the payload header
// version from statusView.ruleVersion and holds LIST, BUY and TRANSFER on statusView.upgrade (validator cbb749bb4).
export async function agreedRawStatusView(nodes: readonly NodeApiClient[]): Promise<RawView> {
  const compared = nodes.slice(0, STATUS_VIEW_NODES);
  // A transaction relies on it: a read joined to one that fails in transport is asked once more (N7).
  const raws = (await Promise.all(compared.map((node) => node.statusViewRaw({ fullCheck: true })))) as unknown as
    RawView[];
  const height = Math.max(...raws.map((raw) => raw.height));
  const atHeight = raws.filter((raw) => raw.height === height);
  const agreed = findAgreedRoot(atHeight.map(chainAndRuleState));
  const view = atHeight.find((raw) => chainAndRuleState(raw) === agreed);
  if (view === undefined || typeof view.stateRoot !== 'string' || atHeight.length * 3 < compared.length * 2) {
    throw Object.assign(new Error('nodes disagree on the chain state'), { code: 'NODE_DISAGREEMENT' });
  }
  return view;
}

function chainAndRuleState(raw: RawView): string {
  const rules = raw as { ruleVersion?: unknown; upgrade?: { quietPeriod?: unknown } };
  return JSON.stringify([raw.stateRoot, rules.ruleVersion ?? null, rules.upgrade?.quietPeriod ?? null]);
}

export async function nodeFeeRate(node: NodeApiClient) {
  const fees = await node.fees();
  return fees.targets[BUILDER_FEE_TARGET];
}

export class NodeTxBackend implements TxBackend {
  readonly network: ZsatNetwork;

  constructor(private readonly options: NodeBackendOptions) {
    if (options.nodes.length === 0) throw new Error('no node to build transactions against');
    this.network = options.network;
  }

  async statusView() {
    const view = await agreedStatusView(this.options.nodes, this.network);
    return this.options.agreement ? { ...view, agreement: this.options.agreement } : view;
  }

  async feeRate(confirmedSatPerVb: number | undefined) {
    const rate = agreedFeeRate(await readFeeRates(this.options.nodes));
    requireConfirmedFeeRate(confirmedSatPerVb, rate.feeRateSatPerVb);
    return rate;
  }

  async fundingUtxos() {
    if (!this.options.wallet.listUtxos) throw new Error('This wallet cannot list its Bitcoin outputs.');
    const accounts = await this.options.wallet.accounts?.();
    const address = this.options.account.address;
    if (accounts?.length && accounts[0].toLowerCase() !== address.toLowerCase()) {
      throw fundingError('WALLET_ACCOUNT_CHANGED', 'the wallet account changed');
    }
    const wasLocked = accounts?.length === 0;
    if (wasLocked) {
      let unlockedAddress: string;
      try {
        unlockedAddress = (await this.options.wallet.connect()).address;
      } catch {
        throw fundingError('WALLET_LOCKED', 'the wallet unlock request was rejected');
      }
      if (!unlockedAddress) throw fundingError('WALLET_LOCKED', 'the wallet did not unlock');
      if (unlockedAddress.toLowerCase() !== address.toLowerCase()) {
        throw fundingError('WALLET_ACCOUNT_CHANGED', 'the wallet account changed while unlocking');
      }
    }
    const utxos = await this.options.wallet.listUtxos(address);
    if (wasLocked && utxos.length === 0) {
      throw fundingError('WALLET_UTXOS_UNAVAILABLE', 'the unlocked wallet returned no Bitcoin outputs');
    }
    return withoutOtherNetworkAnchors(utxos, this.network);
  }

  async carrierSigningPubKeyHex() {
    return this.options.account.xOnlyPublicKeyHex;
  }

  sign(psbts: readonly string[], plan: readonly SigningPlanEntry[]) {
    return signBatch(this.options.wallet, psbts, plan, this.options.account);
  }

  // Commit before reveal: the transactions are sent in the builder's order, each through the first node.
  async broadcast(rawTransactions: readonly string[]) {
    const txids: string[] = [];
    for (const raw of rawTransactions) {
      try {
        txids.push((await this.options.nodes[0].relayTransaction(raw)).txid);
      } catch (error) {
        throw txids.length === 0 ? error : markSent(error, 'partly', txids[0]);
      }
    }
    if (this.options.mineBlock) await this.options.mineBlock();
    return txids;
  }

  // Ends early only for an answer that waiting cannot change; while the node cannot be reached it asks again, less and
  // less often, until the time is up.
  async awaitConfirmation(txid: string, { timeoutMs = 120_000, pollMs = CONFIRMATION_POLL_MS } = {}) {
    const deadline = Date.now() + timeoutMs;
    const node = this.options.nodes[0];
    let fromHeight: number | undefined;
    let failures = 0;
    for (;;) {
      try {
        // The transaction may have confirmed while the node could not be reached: a late first answer looks back.
        fromHeight ??= Math.max(0, (await node.status()).height - (failures === 0 ? 1 : LATE_START_BLOCKS));
        const { view } = await readScanPage(node, fromHeight);
        failures = 0;
        const block = view.blocks.find((entry) => entry.payloads.some((payload) => payload.txid === txid));
        if (block) return block.height;
        // A page the node ended early (its byte budget) goes on at nextHeight, so no block is skipped.
        if (view.nextHeight !== null && Date.now() < deadline) {
          fromHeight = view.nextHeight;
          continue;
        }
        fromHeight = view.nextHeight ?? Math.max(fromHeight, view.height - 1);
      } catch (error) {
        if (!mayPass(error)) throw error;
        failures += 1;
      }
      const left = deadline - Date.now();
      if (left <= 0) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, Math.min(left, pollMs * retryFactor(failures))));
    }
    throw Object.assign(new Error(`transaction ${txid} is not confirmed yet`), { code: 'NOT_CONFIRMED' });
  }
}

// No answer, a server error (5xx), too many requests, a node still syncing, or scan checks that could not be loaded
// this time (node-client-validation). Anything else is an answer, and asking again gives the same one.
function mayPass(error: unknown): boolean {
  return error instanceof NodeApiError && ((error.status ?? 0) >= 500 || error.status === 429
    || ['OFFLINE', 'TIMEOUT', 'NODE_SYNCING', 'SCAN_CHECK_UNAVAILABLE'].includes(error.code));
}

// After failures in a row: 1, 2, then 4 polls (a minute) between two reads.
function retryFactor(failures: number): number {
  return failures === 0 ? 1 : Math.min(4, 2 ** (failures - 1));
}
