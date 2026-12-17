import { NodeApiError } from './node-client-errors';
import { normalizeNodeUrl } from './node-url';
import type { NotesScanView } from './node-scan-types';
import {
  MAX_RELAY_TX_HEX_CHARS, MAX_SCAN_BLOCKS_PER_PAGE, isSafeIntegerAtLeast, requireRecord, requireFieldElement,
  validateNodeResponse, validateLotsResponse, validateScanResponse, nodeSyncingError, type ScanChecksLoader,
} from './node-client-validation';
import { validateLotQuery } from './node-client-query-validation';
import { hasBoundedNodeBody, readBoundedNodeBodyWithSize } from './node-price-body';
import type { NodeDigestStatusView } from './node-digest-types';
import type { NodeUpgradeView } from './node-upgrade';
import type { MarketLotsView } from './node-market-types';
import type { ListingPresigsView } from './node-listing-presigs-validation';
import { SharedNodeGets, type NodeReadOptions } from './shared-node-gets';
export { NodeApiError, NodeWaitingForStartError } from './node-client-errors';
export type { NodeDigestState, NodeDigestStatusView } from './node-digest-types';
export type { MarketLotView, MarketLotsView } from './node-market-types';
export type { ListingPresigsView } from './node-listing-presigs-validation';
export interface StatusView {
  network: string;
  height: number;
  ruleVersion: number;
  stateRoot: string;
  market: MarketOpenView | null;
  protocol: Record<string, unknown>;
  stats: NodeStatusStats;
  syncStoppedAtHeight: number | null;
  digest?: NodeDigestStatusView;
  upgrade?: NodeUpgradeView; // absent on a node built before rule version 2
  launchPhase?: unknown; // only on a network that launches in two phases; read with readLaunchPhase
}
export interface NodeStatusStats {
  mintStartHeight: number | null;
  mintCloseHeight?: number | null;
  mintSoldAtomic?: string;
  mintedShares?: number;
  minimumStakeAtomic?: string;
  minimumStakeZsat?: string;
  validNodeCount: number;
  marketOpenHeight: number | null;
  blocksUntilMarketOpen: number | null;
}
export interface MarketOpenView {
  open: boolean;
  openedAtHeight: number | null;
  validNodeCount: number;
  requiredNodes: number;
  fallbackActive: boolean;
  fallbackHeight: number | null;
  candidateSinceHeight: number | null;
  opensAtHeight: number | null;
}
export interface MarketPriceView {
  height: number;
  currentPrice: number | null;
  resetHeight: number | null;
  nextEvaluationHeight: number;
  timeoutPriceDropHeight: number | null;
  priceDownTicksRemaining: number;
  nextPriceDownAllowedHeight: number;
  openLotAtomicByPrice: Record<string, string>;
  burnBpsAtPrice: Record<string, number>;
  priceHistory: Array<Record<string, unknown>>;
  priceEvents: Array<Record<string, unknown>>;
}
export type { NoteScanBlock, NoteScanPayload, NotesScanView } from './node-scan-types';
export interface MerklePathView {
  height: number;
  commitment: string;
  leafIndex: number;
  pathElements: string[];
  pathIndices: Array<0 | 1>;
  root: string;
}
export interface NullifierView {
  height: number;
  nullifier: string;
  spent: boolean;
}
export interface MintStageView extends Record<string, unknown> {
  height: number;
  mintSoldAtomic: string;
  soldShares: number;
  mintCloseHeight: number | null;
  stages: Array<{ stage: number; priceSatsPerZsat: number; priceSatsPerShare: number }>;
  currentStage: number;
  soldInCurrentStage: number;
  totalSold: number;
  referralMode?: string; // the node's MINT referral mode (validator 5dad9c4d3; absent before): referral-mode.ts
}
export interface DigestsView extends Record<string, unknown> {
  height: number;
  localRoot: string | null;
  digests: Array<{
    height: number;
    stakeTxid: string;
    stateRoot: string;
    runningVersion: number;
    matchesLocalRoot: boolean | null;
  }>;
}
// The confirmation target transactions are built for: three blocks (GET /fees offers 1, 3 and 6).
export const BUILDER_FEE_TARGET = '3';
// Rate per confirmation target; estimated false means the node had no estimate and used the relay minimum.
export interface NodeFees {
  targets: Record<'1' | '3' | '6', { feeRateSatPerVb: number; estimated: boolean }>;
}
export interface NodeEndpoint {
  stakeId: string;
  apiUrl: string;
  lastDigestHeight: number;
}
export interface NodeClientOptions {
  fetcher?: typeof fetch;
  timeoutMs?: number;
  retryDelaysMs?: number[];
  // Until the node first answers: shorter, so an unreachable node is reported in about 13 s.
  firstContact?: { timeoutMs: number; retryDelaysMs: number[] };
  // FOR TESTS ONLY: stands in for the loader of the /notes/scan checks (node-client-validation.ts), so a test can make
  // the load fail. Production code leaves it out and gets the real on-demand import.
  loadScanChecks?: ScanChecksLoader;
}
const FIRST_CONTACT = { timeoutMs: 6_000, retryDelaysMs: [500] };
export class NodeApiClient {
  readonly url: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retryDelaysMs: number[];
  private readonly firstContact: { timeoutMs: number; retryDelaysMs: number[] };
  private offline = false;
  // Set by the first answer; from then on requests use the longer steady-state timeouts.
  private answered = false;
  private readonly sharedGets = new SharedNodeGets();
  private readonly loadScanChecks?: ScanChecksLoader;
  constructor(url: string, options: NodeClientOptions = {}) {
    try {
      this.url = normalizeNodeUrl(url);
    } catch {
      throw new NodeApiError('INVALID_PARAMETER',
        'node URL must be absolute http(s), without credentials or query data');
    }
    // Called as a plain function: a browser's fetch throws "Illegal invocation" when called as a method of this client.
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.retryDelaysMs = options.retryDelaysMs ?? [200, 500];
    this.firstContact = options.firstContact ?? FIRST_CONTACT;
    this.loadScanChecks = options.loadScanChecks;
  }
  get isOffline() { return this.offline; }
  async status(options?: NodeReadOptions) { return await this.get('/status', options) as StatusView; }
  async params(options?: NodeReadOptions) { return await this.get('/params', options) as Record<string, unknown>; }
  async marketLots(options: { minPrice?: number; maxPrice?: number; offset?: number; limit?: number } = {},
    read?: NodeReadOptions) {
    validateLotQuery(options);
    const query = new URLSearchParams();
    if (options.minPrice !== undefined) query.set('minPrice', String(options.minPrice));
    if (options.maxPrice !== undefined) query.set('maxPrice', String(options.maxPrice));
    if (options.offset !== undefined) query.set('offset', String(options.offset));
    query.set('limit', String(options.limit ?? 100));
    return await this.get(`/market/lots?${query}`, read) as MarketLotsView;
  }
  async marketPrice() { return await this.get('/market/price') as MarketPriceView | null; }
  async listingPresigs(listingTxid: string): Promise<ListingPresigsView> {
    if (!/^[0-9a-f]{64}$/.test(listingTxid)) {
      throw new NodeApiError('INVALID_PARAMETER', 'listing txid must be lowercase hex');
    }
    return await this.get(`/listings/${listingTxid}/presigs`) as ListingPresigsView;
  }
  async mintStage() { return await this.get('/mint/stage') as MintStageView; }
  async notesScan(fromHeight = 0, limit = MAX_SCAN_BLOCKS_PER_PAGE) {
    if (!Number.isSafeInteger(fromHeight) || fromHeight < 0 || fromHeight > 2 ** 32
      || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SCAN_BLOCKS_PER_PAGE) {
      throw new NodeApiError('INVALID_PARAMETER', 'notes scan limit must be 1 to 144 blocks');
    }
    return await this.get(`/notes/scan?fromHeight=${fromHeight}&limit=${limit}`) as NotesScanView;
  }
  async merklePath(commitment: string) {
    const path = `/merkle/path/${encodeURIComponent(requireFieldElement(commitment, 'commitment'))}`;
    return await this.get(path) as MerklePathView;
  }
  async nullifier(nullifier: string) {
    const path = `/nullifiers/${encodeURIComponent(requireFieldElement(nullifier, 'nullifier'))}`;
    return await this.get(path) as NullifierView;
  }
  async nodes() { return await this.get('/nodes') as NodeEndpoint[]; }
  async statusViewRaw(read?: NodeReadOptions) {
    return await this.get('/status-view', read) as Record<string, unknown>;
  }
  // A BUY's state proof (listing, lot, payer binding, referrers); the wallet checks it with verifyStateProof.
  async buyProof(listingTxid: string, lotIndex: number, payerScriptHex: string, referrerPk?: string) {
    if (!/^[0-9a-f]{64}$/.test(listingTxid) || !isSafeIntegerAtLeast(lotIndex)
      || !/^(?:[0-9a-f]{2})+$/.test(payerScriptHex)
      || (referrerPk !== undefined && !/^(0|[1-9][0-9]*)$/.test(referrerPk))) {
      throw new NodeApiError('INVALID_PARAMETER', 'buy proof needs a listing, lot index, payer script, referrer');
    }
    const query = new URLSearchParams({ payerScriptHex, ...(referrerPk === undefined ? {} : { referrerPk }) });
    return await this.get(`/buy-proof/${listingTxid}/${lotIndex}?${query}`);
  }
  async fees() { return await this.get('/fees') as NodeFees; }
  async digests(height: number, options?: NodeReadOptions) {
    if (!isSafeIntegerAtLeast(height)) {
      throw new NodeApiError('INVALID_PARAMETER', 'height must be a nonnegative integer');
    }
    return await this.get(`/digests/${height}`, options) as DigestsView;
  }
  async relayTransaction(rawTxHex: string) {
    if (rawTxHex.length > MAX_RELAY_TX_HEX_CHARS || !/^(?:[0-9a-f]{2})+$/i.test(rawTxHex)) {
      throw new NodeApiError('INVALID_PARAMETER', 'transaction must be hex and at most 800000 characters');
    }
    const response = await this.request('/relay/tx', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: rawTxHex,
    });
    return response as { txid: string };
  }
  // Shared while in flight (shared-node-gets.ts). Public for reads defined beside their on-demand checks (scan v2).
  get(path: string, options?: NodeReadOptions) {
    return this.sharedGets.get(path, () => this.request(path, { method: 'GET' }), options);
  }
  private async request(path: string, init: RequestInit): Promise<unknown> {
    let lastError: unknown;
    const { timeoutMs, retryDelaysMs } = this.answered
      ? { timeoutMs: this.timeoutMs, retryDelaysMs: this.retryDelaysMs }
      : this.firstContact;
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await this.fetcher(new URL(path, this.url), { ...init, signal: controller.signal });
        let body: unknown;
        let bytes: number | undefined;
        try {
          if (hasBoundedNodeBody(path)) ({ body, bytes } = await readBoundedNodeBodyWithSize(response, path));
          else body = await response.json();
        } catch (error) {
          if (error instanceof NodeApiError) throw error;
          throw new NodeApiError('INVALID_RESPONSE', `${path}: response: invalid JSON`, response.status, 'response');
        }
        const syncingError = nodeSyncingError(path, body, response.status);
        if (syncingError) {
          this.offline = false;
          this.answered = true;
          throw syncingError;
        }
        if (!response.ok) {
          let detail: Record<string, unknown>;
          try {
            const error = requireRecord(body, 'error response').error;
            detail = requireRecord(error, 'error response.error');
          } catch {
            throw new NodeApiError('INVALID_RESPONSE', `${path}: error: malformed error response`, response.status,
              'error');
          }
          // 503 NODE_OUTDATED: the node is up, but refuses new trading requests until it is upgraded.
          if (detail.code === 'NODE_OUTDATED') [this.offline, this.answered] = [false, true];
          throw new NodeApiError(String(detail.code ?? 'NODE_ERROR'), String(detail.message ?? 'node request failed'),
            response.status);
        }
        this.offline = false;
        this.answered = true;
        // Scan and market lot answers are checked before they are returned, by checks loaded on demand.
        if (path.startsWith('/notes/scan')) return await validateScanResponse(path, body, bytes, this.loadScanChecks);
        if (path.startsWith('/market/lots')) return await validateLotsResponse(path, body);
        return await validateNodeResponse(path, body);
      } catch (error) {
        lastError = error;
        const answersTheSameOnRetry = /^(NODE_SYNCING|NODE_OUTDATED|UPGRADE_QUIET_PERIOD)$/;
        if (error instanceof NodeApiError && answersTheSameOnRetry.test(error.code)) throw error;
        if (error instanceof NodeApiError && error.status && error.status < 500) throw error;
        if (error instanceof NodeApiError && !error.status) throw error;
        const timedOut = error instanceof DOMException && error.name === 'AbortError';
        if (timedOut) {
          lastError = new NodeApiError('TIMEOUT', 'node request timed out');
          if (attempt >= retryDelaysMs.length) break;
        }
        if (timedOut) {
          // Timeouts follow the same backoff schedule as network and server failures.
        } else if (error instanceof NodeApiError && error.status && error.status >= 500) {
          if (attempt >= retryDelaysMs.length) break;
        } else if (error instanceof TypeError) {
          if (attempt >= retryDelaysMs.length) break;
        } else {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
      } finally {
        clearTimeout(timeout);
      }
    }
    this.offline = true;
    if (lastError instanceof NodeApiError) throw lastError;
    throw new NodeApiError('OFFLINE', 'node is offline');
  }
}
