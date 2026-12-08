// GET /notes/scan: raw public block data the wallet decrypts and matches locally. Every field is checked for type and
// size here; the validator's scanner and note tree check the values themselves (commitments, roots, records).
import { NodeApiError } from './node-client-errors';
import { KNOWN_SCAN_ACC_VERSION, type ScanCommitmentView } from './node-scan-types';
import {
  isRecord, isSafeIntegerAtLeast, pick, requireHash, requireRecord, throwInvalid,
} from './node-validation-helpers';

const MAX_SCAN_BLOCKS_PER_PAGE = 144;
// The node's page rules (validator 2c1cf1774 node-api/views.mjs notesScanView): at most `limit` blocks, in height
// order from fromHeight (heights without a block record are skipped), and the page ends before the next block would
// take the blocks' JSON past SCAN_PAGE_BYTE_BUDGET; one block is always sent however large. nextHeight is where the
// next page starts, or null at the tip. A page has no fixed number of records: an earlier cap of 500 records per page
// would have stopped wallet scans for good past about 70 transactions in 144 blocks.
// COPY of the validator's SCAN_PAGE_BYTE_BUDGET (node-api/views.mjs), which browser code cannot import yet: it must
// stay equal to the pinned validator's value. When the validator exports it, import it instead of this copy.
export const SCAN_PAGE_BYTE_BUDGET = 1_500_000;
// The commas between up to 144 blocks and the page's own fields, with room to spare.
const SCAN_PAGE_BYTE_ALLOWANCE = 16_384;
const MAX_PAYLOAD_HEX_CHARS = 800_000;

// Fable review N-2: the scanner reads only the record fields scanAcc covers. scanAcc hashes each record reduced to
// these lists (validator note-scan-agreement.mjs normalizeNoteScanBlocks), so another node confirming a block's scanAcc
// says nothing about any other field. A lying node could add one (a spendKeyIndex in a claim note, a leafIndex in a
// refund, a viewKeyIndex in REFUND sourceData) and stop the wallet counting its notes. COPIES of the validator's lists:
// tests/node-scan-acc-fields.test.ts holds them equal to what the pinned validator's normalizeNoteScanBlocks keeps,
// and checks that each field kept here changes scanAcc. A commitment record's txIndex is hashed but not needed, and
// its payloadDecodeFailure is a diagnostic scanAcc leaves out: both are dropped.
export const SCAN_RECORD_FIELDS = {
  payloads: ['txid', 'txIndex', 'payloadHex'],
  newCommitments: ['leafIndex', 'commitment', 'txid', 'type', 'ciphertextHex'],
  sourceData: ['role', 'listingTxid', 'lotIndex', 'buyerPk', 'buyerKeyIndex', 'valueAtomic', 'unstakeRefundPk',
    'stakeAtomic', 'sellerRefundPk', 'sellerRefundViewPkHex', 'sellerRecognitionCiphertextHex', 'shareTableAtomic'],
  refunds: ['listingTxid', 'lotIndex', 'spendingTxid', 'commitment'],
  mints: ['txid', 'buyerPk', 'rewardOwnerPk', 'rewardRole', 'rewardValueAtomic', 'rewardCredits', 'shares', 'stage',
    'totalPriceSats', 'allocatedAtomic', 'entitlementIds'],
  claims: ['txid', 'entitlementIds'],
  claimNote: ['assetId', 'ownerPk', 'buyerKeyIndex', 'commitment', 'rho', 'valueAtomic', 'credits'],
};
// Display only, not hashed: a BUY record's unitPriceSats, a canonical decimal string (the validator's chain follower
// writes it on BUY records only). It is shown only when every agreeing node reports the same value
// (buy-price-agreement.ts), and never used to recognize a note. On any other record it is dropped (twentieth review
// L-1: in a REFUND it would seed the listing cache, and the history would show a made-up price).
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]*)$/;
function displaySourceData(type: unknown, sourceData: Record<string, unknown>): Record<string, unknown> {
  const price = sourceData.unitPriceSats;
  return type === 'BUY' && typeof price === 'string' && CANONICAL_DECIMAL.test(price) ? { unitPriceSats: price } : {};
}
const FIELD_PATTERN = /^(0|[1-9][0-9]{0,77})$/;
const PAYLOAD_PATTERN = /^(?:[0-9a-f]{2})+$/;

// fromHeight is left out when the path did not name one (the view's own is used).
export type ScanPageRequest = { fromHeight?: number; limit: number; bytes?: number };

// The range a /notes/scan path asked for (node-client.ts notesScan), with the answer's size in bytes when it was read.
export function scanPageRequest(path: string, bytes?: number): ScanPageRequest {
  const query = new URLSearchParams(path.slice(path.indexOf('?') + 1));
  const limit = query.has('limit') ? Number(query.get('limit')) : MAX_SCAN_BLOCKS_PER_PAGE;
  return { ...(query.has('fromHeight') ? { fromHeight: Number(query.get('fromHeight')) } : {}), limit,
    ...(bytes === undefined ? {} : { bytes }) };
}

function fieldElements(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string' && FIELD_PATTERN.test(entry))) {
    throwInvalid(field, 'must be a list of decimal field elements');
  }
  return value as string[];
}

function records(value: unknown, field: string): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throwInvalid(field, 'must be a list of records');
  return value.map((entry, index) => requireRecord(entry, `${field}[${index}]`));
}

function payloads(value: unknown, field: string) {
  return records(value, field).map((raw, index) => {
    requireHash(raw.txid, `${field}[${index}].txid`);
    if (!isSafeIntegerAtLeast(raw.txIndex) || typeof raw.payloadHex !== 'string'
      || raw.payloadHex.length > MAX_PAYLOAD_HEX_CHARS || !PAYLOAD_PATTERN.test(raw.payloadHex)) {
      throwInvalid(`${field}[${index}]`, 'has invalid txIndex or payloadHex');
    }
    return pick(raw, SCAN_RECORD_FIELDS.payloads);
  });
}

// A claim with its note, when it has one, reduced to the fields scanAcc covers. A note that is not a record is kept
// as it is: the scanner skips it.
function claimRecord(claim: Record<string, unknown>) {
  const picked = pick(claim, SCAN_RECORD_FIELDS.claims);
  if (claim.note === undefined) return picked;
  return { ...picked, note: isRecord(claim.note) ? pick(claim.note, SCAN_RECORD_FIELDS.claimNote) : claim.note };
}

function scanBlock(item: unknown, field: string, scanAccKnown: boolean) {
  const block = requireRecord(item, field);
  // L-5: whether a block has a scanAcc is read per block; a node restored from a checkpoint sends none.
  if (block.scanAcc !== undefined) requireHash(block.scanAcc, `${field}.scanAcc`);
  requireHash(block.hash, `${field}.hash`);
  requireHash(block.stateRoot, `${field}.stateRoot`);
  if (!isSafeIntegerAtLeast(block.height) || !isSafeIntegerAtLeast(block.firstLeafIndex)
    || !isSafeIntegerAtLeast(block.leafCount)
    || !Number.isSafeInteger(block.firstLeafIndex + block.leafCount)) {
    throwInvalid(field, 'has invalid height or leaf range');
  }
  const firstLeafIndex = block.firstLeafIndex as number;
  const leafCount = block.leafCount as number;
  // Validator 08w: every block carries its new leaves and the note root after them; a node that leaves either out
  // is answering wrongly, and the wallet cannot keep its note tree from it.
  const leaves = fieldElements(block.leaves, `${field}.leaves`);
  if (leaves.length !== leafCount) throwInvalid(`${field}.leaves`, 'must match leafCount');
  const newCommitments = records(block.newCommitments, `${field}.newCommitments`).map((entry, index):
    Record<string, unknown> => {
    const entryField = `${field}.newCommitments[${index}]`;
    if (!isSafeIntegerAtLeast(entry.leafIndex) || entry.leafIndex < firstLeafIndex
      || entry.leafIndex >= firstLeafIndex + leafCount || typeof entry.commitment !== 'string'
      || !FIELD_PATTERN.test(entry.commitment) || !(entry.txid === null || typeof entry.txid === 'string')
      || typeof entry.type !== 'string') {
      throwInvalid(entryField, 'has invalid commitment record fields');
    }
    if (typeof entry.txid === 'string') requireHash(entry.txid, `${entryField}.txid`);
    const wireSourceData = entry.sourceData === undefined ? undefined
      : requireRecord(entry.sourceData, `${entryField}.sourceData`);
    const sourceData = wireSourceData === undefined ? undefined
      : { ...pick(wireSourceData, SCAN_RECORD_FIELDS.sourceData), ...displaySourceData(entry.type, wireSourceData) };
    if (sourceData !== undefined) {
      for (const value of Object.values(sourceData)) {
        // A REFUND record's shareTableAtomic is the listing's lot values as decimal strings (validator chain-follower).
        const isDecimalList = Array.isArray(value) && value.length <= 100
          && value.every((item) => typeof item === 'string' && CANONICAL_DECIMAL.test(item));
        const isSafeInteger = typeof value === 'number' && Number.isSafeInteger(value);
        if (!(typeof value === 'string' || isSafeInteger || isDecimalList)) {
          throwInvalid(`${entryField}.sourceData`, 'must contain only strings, safe integers and decimal string lists');
        }
      }
    }
    if (entry.ciphertextHex !== undefined && (typeof entry.ciphertextHex !== 'string'
      || entry.ciphertextHex.length > MAX_PAYLOAD_HEX_CHARS || !PAYLOAD_PATTERN.test(entry.ciphertextHex))) {
      throwInvalid(`${entryField}.ciphertextHex`, 'must be bounded lowercase hexadecimal bytes');
    }
    return { ...pick(entry, SCAN_RECORD_FIELDS.newCommitments),
      ...(sourceData === undefined ? {} : { sourceData }) };
  });
  // One record per new leaf, in leaf order, naming that leaf (validator chain-follower.mjs writes them together).
  if (block.newCommitments !== undefined && (newCommitments.length !== leafCount
    || newCommitments.some((entry, index) => entry.leafIndex !== firstLeafIndex + index
      || entry.commitment !== leaves[index]))) {
    throwInvalid(`${field}.newCommitments`, 'must be one record per new leaf, in leaf order');
  }
  if (typeof block.noteRoot !== 'string' || !FIELD_PATTERN.test(block.noteRoot)) {
    throwInvalid(`${field}.noteRoot`, 'must be a decimal field element');
  }
  const checked = {
    height: block.height,
    hash: block.hash,
    stateRoot: block.stateRoot,
    firstLeafIndex: block.firstLeafIndex,
    leafCount: block.leafCount,
    leaves,
    ...(block.newCommitments === undefined ? {} : { newCommitments }),
    noteRoot: block.noteRoot,
    payloads: payloads(block.payloads, `${field}.payloads`),
    refunds: records(block.refunds, `${field}.refunds`).map((refund) => pick(refund, SCAN_RECORD_FIELDS.refunds)),
    nullifiers: block.nullifiers === undefined ? [] : fieldElements(block.nullifiers, `${field}.nullifiers`),
    mints: records(block.mints, `${field}.mints`).map((mint) => pick(mint, SCAN_RECORD_FIELDS.mints)),
    claims: records(block.claims, `${field}.claims`).map(claimRecord),
    ...(scanAccKnown && block.scanAcc !== undefined ? { scanAcc: block.scanAcc } : {}),
  };
  return Object.defineProperty(checked, 'wire', { value: block, enumerable: false });
}

// The page's heights and leaf ranges follow on from each other and from the request; a page of more than one block
// stays within the node's byte budget. A page too large for its rules is SCAN_PAGE_TOO_LARGE, which the reader
// answers by asking again for fewer blocks (node-scan-pages.ts).
type CheckedBlock = { height: number; firstLeafIndex: number; leafCount: number };

function requirePageShape(view: Record<string, unknown>, blocks: CheckedBlock[], request: ScanPageRequest) {
  const { height, fromHeight, nextHeight } = view as { height: number; fromHeight: number; nextHeight: number | null };
  if ((request.fromHeight !== undefined && fromHeight !== request.fromHeight) || blocks.length > request.limit) {
    throwInvalid('notes.scan', 'does not answer the requested range');
  }
  let previous = fromHeight - 1;
  blocks.forEach((block, index) => {
    const before = blocks[index - 1];
    if (block.height <= previous || block.height > height || (nextHeight !== null && block.height >= nextHeight)) {
      throwInvalid(`notes.scan.blocks[${index}]`, 'is out of the page\'s height order');
    }
    if (before && block.firstLeafIndex !== before.firstLeafIndex + before.leafCount) {
      throwInvalid(`notes.scan.blocks[${index}]`, 'does not continue the leaf range of the block before it');
    }
    previous = block.height;
  });
  if (nextHeight !== null && (nextHeight <= fromHeight || nextHeight > height)) {
    throwInvalid('notes.scan.nextHeight', 'must be past fromHeight and not past the tip');
  }
  if (blocks.length > 1 && request.bytes !== undefined
    && request.bytes > SCAN_PAGE_BYTE_BUDGET + SCAN_PAGE_BYTE_ALLOWANCE) {
    throw new NodeApiError('SCAN_PAGE_TOO_LARGE',
      `notes scan page of ${blocks.length} blocks is ${request.bytes} bytes`);
  }
}

export function validateNotes(value: unknown, request?: ScanPageRequest): Record<string, unknown> {
  const view = requireRecord(value, 'notes scan');
  if (!isSafeIntegerAtLeast(view.height, -1) || !isSafeIntegerAtLeast(view.fromHeight)
    || !(view.nextHeight === null || isSafeIntegerAtLeast(view.nextHeight))
    || !Array.isArray(view.blocks) || view.blocks.length > MAX_SCAN_BLOCKS_PER_PAGE) {
    throwInvalid('notes.scan.blocks', 'must be an array of at most 144 blocks with valid range fields');
  }
  const scanAccKnown = view.scanAccVersion === KNOWN_SCAN_ACC_VERSION;
  const blocks = view.blocks.map((item, index) => scanBlock(item, `notes.scan.blocks[${index}]`, scanAccKnown));
  requirePageShape(view, blocks as CheckedBlock[],
    request ?? { limit: MAX_SCAN_BLOCKS_PER_PAGE });
  return { height: view.height, fromHeight: view.fromHeight, nextHeight: view.nextHeight, blocks };
}

// version is passed on for the reader to judge (scan-commitment.ts).
export function validateScanCommitment(value: unknown, height: number): ScanCommitmentView {
  const view = requireRecord(value, 'notes scan commitment');
  if (!isSafeIntegerAtLeast(view.version, 1) || view.height !== height) {
    throwInvalid('notes.scanCommitment', 'must give a version and the height asked for');
  }
  requireHash(view.hash, 'notes.scanCommitment.hash');
  requireHash(view.stateRoot, 'notes.scanCommitment.stateRoot');
  requireHash(view.scanAcc, 'notes.scanCommitment.scanAcc');
  if (typeof view.noteRoot !== 'string' || !FIELD_PATTERN.test(view.noteRoot)) {
    throwInvalid('notes.scanCommitment.noteRoot', 'must be a decimal field element');
  }
  return pick(view, ['version', 'height', 'hash', 'stateRoot', 'noteRoot', 'scanAcc']) as unknown as ScanCommitmentView;
}

const COMMITMENT_PATH = /^\/notes\/scan-commitment\/(0|[1-9][0-9]*)$/;

// Every answer under /notes/scan: a scan page, or one block's scan commitment.
export function validateScanAnswer(path: string, value: unknown, bytes?: number): unknown {
  const commitment = COMMITMENT_PATH.exec(path);
  if (commitment) return validateScanCommitment(value, Number(commitment[1]));
  return validateNotes(value, scanPageRequest(path, bytes));
}
