// /notes/scan response: raw public block data the wallet decrypts and matches locally.
export interface NoteScanPayload {
  txid: string;
  txIndex: number;
  payloadHex: string;
}
export interface NoteScanBlock {
  height: number;
  hash: string;
  stateRoot: string;
  firstLeafIndex: number;
  leafCount: number;
  // Validator 08w ②: the leaves this block added, in order, and the note root after them.
  leaves: string[];
  newCommitments?: Array<{
    leafIndex: number;
    commitment: string;
    txid: string | null;
    type: string;
    sourceData?: Record<string, string | number>;
    ciphertextHex?: string;
  }>;
  noteRoot: string;
  // Scan v2 (validator a28947a89): the scan accumulator after this block, when the node sent one in a version this
  // site knows (node-scan-validation.ts). Absent otherwise: unchecked, not a lie.
  scanAcc?: string;
  // The block as parsed from the wire, before the checks picked its fields: scanAcc is computed over it (validator
  // FRONTEND-NOTES L-4). Not enumerable, so copies and comparisons of the checked block leave it out.
  readonly wire?: Readonly<Record<string, unknown>>;
  payloads: NoteScanPayload[];
  // Public records the wallet matches locally (validator 08h2b); never queried per owner or per note.
  refunds?: Array<{ listingTxid: string; lotIndex: number; spendingTxid: string; commitment: string }>;
  nullifiers?: string[];
  mints?: Array<{
    txid: string;
    buyerPk: string;
    rewardOwnerPk?: string | null;
    rewardRole?: string | null;
    rewardValueAtomic?: string | null;
    rewardCredits?: string | null;
    shares: string;
    stage: number;
    totalPriceSats: string;
    allocatedAtomic: string;
    entitlementIds: string[];
  }>;
  claims?: Array<{
    txid: string;
    entitlementIds: string[];
    note?: {
      assetId: string | number;
      ownerPk: string;
      buyerKeyIndex: string;
      commitment: string;
      rho: string;
      valueAtomic: string;
      credits: number | string;
    };
  }>;
}
export interface NotesScanView {
  height: number;
  fromHeight: number;
  nextHeight: number | null;
  blocks: NoteScanBlock[];
}

// COPY of the validator's SCAN_ACC_VERSION (wallet-browser), kept here so the scan checks do not load the wallet
// bundle; tests/node-scan-acc.test.ts holds it equal to the pinned validator's. Blocks of a page in another version
// have their scanAcc left out, and such a commitment counts as none: the site must ship before nodes raise it.
export const KNOWN_SCAN_ACC_VERSION = 1;

// GET /notes/scan-commitment/:height (validator a28947a89): one block's hash, roots and scanAcc, for comparing a scan
// with the other nodes.
export interface ScanCommitmentView {
  version: number;
  height: number;
  hash: string;
  stateRoot: string;
  noteRoot: string;
  scanAcc: string;
}
