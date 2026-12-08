import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanAccBlockText } from 'zerosats-validator/scan-digests';
import { SCAN_RECORD_FIELDS, validateNotes } from '../src/api/node-scan-validation';
import { validator } from '../src/server/regtest-paths';

// Fable review N-2: the scanner reads only record fields that scanAcc covers, so a node that adds or changes any other
// field cannot change what the wallet finds while another node confirms the block's scanAcc.
const tx = (byte: string) => byte.repeat(32);
const HONEST_BLOCK = {
  height: 6, hash: tx('ab'), stateRoot: tx('cd'), firstLeafIndex: 7, leafCount: 3, leaves: ['11', '12', '13'],
  noteRoot: '67890', previousNoteRoot: '0', frontier: [], stateRootGroupRoots: { notes: tx('ee') },
  payloadDecodeFailureCount: 0,
  payloads: [{ txid: tx('01'), txIndex: 1, payloadHex: '5a53' }],
  newCommitments: [
    { leafIndex: 7, commitment: '11', txid: tx('01'), type: 'BUY', ciphertextHex: 'aa', txIndex: 1,
      sourceData: { listingTxid: tx('02'), lotIndex: 0, buyerPk: '9', buyerKeyIndex: '3', valueAtomic: '100',
        unitPriceSats: '15' } },
    { leafIndex: 8, commitment: '12', txid: tx('03'), type: 'REFUND',
      sourceData: { listingTxid: tx('02'), lotIndex: 1, sellerRefundPk: '5', sellerRefundViewPkHex: 'bb',
        sellerRecognitionCiphertextHex: 'cc', shareTableAtomic: ['100', '200'] } },
    { leafIndex: 9, commitment: '13', txid: tx('05'), type: 'STAKE',
      sourceData: { unstakeRefundPk: '6', stakeAtomic: '7', role: 'buyer' } },
  ],
  refunds: [{ listingTxid: tx('02'), lotIndex: 1, spendingTxid: tx('03'), commitment: '12' }],
  nullifiers: ['555'],
  mints: [{ txid: tx('01'), buyerPk: '9', rewardOwnerPk: null, rewardRole: null, rewardValueAtomic: null,
    rewardCredits: null, shares: '1', stage: 1, totalPriceSats: '10', allocatedAtomic: '20', entitlementIds: ['e1'] }],
  claims: [{ txid: tx('04'), entitlementIds: ['e0'], note: { assetId: '1', ownerPk: '8', buyerKeyIndex: '2',
    commitment: '6', rho: '7', valueAtomic: '8', credits: '0' } }],
};
// Display only: never hashed, shown only when every agreeing node reports the same value (buy-price-agreement.ts).
const DISPLAY_ONLY = new Set(['newCommitments.0.sourceData.unitPriceSats']);

const checkedBlock = (block: unknown) =>
  (validateNotes({ height: 9, fromHeight: 6, nextHeight: null, blocks: [block] }) as { blocks: object[] }).blocks[0];

// Every path to a value (string, number, boolean or null) in a JSON-like value.
function leafPaths(value: unknown, path: string[] = []): string[][] {
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => leafPaths(child, [...path, key]));
  }
  return [path];
}

function changedAt(value: unknown, path: string[]): unknown {
  const copy = structuredClone(value) as Record<string, unknown>;
  let parent = copy;
  for (const key of path.slice(0, -1)) parent = parent[key] as Record<string, unknown>;
  const last = path[path.length - 1];
  const old = parent[last];
  parent[last] = typeof old === 'number' ? old + 1 : old === null ? '1' : `${String(old)}1`;
  return copy;
}

function withExtraFields(block: typeof HONEST_BLOCK) {
  const copy = structuredClone(block) as typeof HONEST_BLOCK & Record<string, unknown>;
  const extra = { spendKeyIndex: '999999', viewKeyIndex: 4, leafIndex: 0, junk: 'x' };
  for (const records of [copy.payloads, copy.refunds, copy.mints, copy.claims]) {
    for (const record of records) Object.assign(record, extra);
  }
  // A commitment record's leafIndex is hashed; its other added fields are not.
  for (const record of copy.newCommitments) Object.assign(record, { spendKeyIndex: '999999', junk: 'x' });
  for (const record of copy.newCommitments) Object.assign(record.sourceData, extra);
  for (const claim of copy.claims) Object.assign(claim.note, extra);
  return copy;
}

describe('scan records the wallet reads (N-2)', () => {
  it('reads no field that scanAcc leaves out', () => {
    const checked = checkedBlock(HONEST_BLOCK);
    const honestText = scanAccBlockText(HONEST_BLOCK);
    const paths = leafPaths(checked).filter((path) => path[0] !== 'scanAcc' && !DISPLAY_ONLY.has(path.join('.')));
    expect(paths.length).toBeGreaterThan(60);
    for (const path of paths) {
      expect(scanAccBlockText(changedAt(HONEST_BLOCK, path) as Record<string, unknown>), path.join('.'))
        .not.toBe(honestText);
    }
  });

  it('drops fields a node adds outside scanAcc, the N-2 cases among them', () => {
    const lying = withExtraFields(HONEST_BLOCK);
    expect(scanAccBlockText(lying)).toBe(scanAccBlockText(HONEST_BLOCK));
    expect(checkedBlock(lying)).toEqual(checkedBlock(HONEST_BLOCK));
    const checked = checkedBlock(lying) as typeof HONEST_BLOCK;
    expect(checked.claims[0].note).not.toHaveProperty('spendKeyIndex');
    expect(checked.refunds[0]).not.toHaveProperty('leafIndex');
    expect(checked.newCommitments[1].sourceData).not.toHaveProperty('viewKeyIndex');
  });

  it('keeps the display-only unit price and leaves a claim without a note as it is', () => {
    const checked = checkedBlock({ ...HONEST_BLOCK, claims: [{ txid: tx('04'), entitlementIds: ['e0'] }] }) as
      typeof HONEST_BLOCK;
    expect(checked.newCommitments[0].sourceData).toHaveProperty('unitPriceSats', '15');
    expect(checked.claims[0]).toEqual({ txid: tx('04'), entitlementIds: ['e0'] });
  });
});

// Twentieth review L-2: the field lists above are copies; the validator does not export its own. Every name the
// validator's note-scan-agreement module spells out is put on every record of a block, and its normalizeNoteScanBlocks
// shows which it keeps: the copies must keep the same, so a field the validator adds to scanAcc later fails here.
describe('the field lists, against the pinned validator', () => {
  it('keep what normalizeNoteScanBlocks keeps, but the two commitment fields the wallet drops', async () => {
    const modulePath = join(realpathSync(validator), 'src/note-scan-agreement.mjs');
    const { normalizeNoteScanBlocks } = await import(/* @vite-ignore */ pathToFileURL(modulePath).href);
    const names = [...new Set([...readFileSync(modulePath, 'utf8').matchAll(/"([A-Za-z][A-Za-z0-9]*)"/g)]
      .map((match) => match[1]))];
    expect(names.length).toBeGreaterThan(40);
    const everything = () => Object.fromEntries(names.map((name) => [name, '1']));
    const [kept] = normalizeNoteScanBlocks([{
      payloads: [everything()],
      newCommitments: [{ ...everything(), sourceData: everything() }],
      refunds: [everything()],
      mints: [everything()],
      claims: [{ ...everything(), note: everything() }],
    }]);
    const keys = (record: object) => Object.keys(record).sort();
    const sorted = (fields: readonly string[]) => [...fields].sort();
    expect(sorted(SCAN_RECORD_FIELDS.payloads)).toEqual(keys(kept.payloads[0]));
    const { sourceData, ...commitment } = kept.newCommitments[0];
    expect(sorted([...SCAN_RECORD_FIELDS.newCommitments, 'payloadDecodeFailure', 'txIndex'])).toEqual(keys(commitment));
    expect(sorted(SCAN_RECORD_FIELDS.sourceData)).toEqual(keys(sourceData));
    expect(sorted(SCAN_RECORD_FIELDS.refunds)).toEqual(keys(kept.refunds[0]));
    expect(sorted(SCAN_RECORD_FIELDS.mints)).toEqual(keys(kept.mints[0]));
    const { note, ...claim } = kept.claims[0];
    expect(sorted(SCAN_RECORD_FIELDS.claims)).toEqual(keys(claim));
    expect(sorted(SCAN_RECORD_FIELDS.claimNote)).toEqual(keys(note));
  });
});

// Twentieth review L-1: the display-only unit price is kept on a BUY record only, as a canonical decimal string.
describe('the unit price a record keeps', () => {
  const withPrice = (type: string, unitPriceSats: unknown) => {
    const block = structuredClone(HONEST_BLOCK);
    const record = block.newCommitments[1] as { type: string; sourceData: Record<string, unknown> };
    record.type = type;
    record.sourceData.unitPriceSats = unitPriceSats;
    return (checkedBlock(block) as typeof HONEST_BLOCK).newCommitments[1].sourceData as Record<string, unknown>;
  };

  it('is dropped from a REFUND or STAKE record', () => {
    expect(withPrice('REFUND', '15')).not.toHaveProperty('unitPriceSats');
    expect(withPrice('STAKE', '15')).not.toHaveProperty('unitPriceSats');
  });

  it('is kept on a BUY record only as a canonical decimal string', () => {
    expect(withPrice('BUY', '15')).toHaveProperty('unitPriceSats', '15');
    for (const price of ['015', '1.5', '-1', '', 15]) expect(withPrice('BUY', price)).not.toHaveProperty('unitPriceSats');
  });
});
