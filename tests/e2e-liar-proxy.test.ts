import { describe, expect, it } from 'vitest';
import {
  LIES, flipHexCharacter, flipSignatureByte, otherValue, withSelfListed, type NodeAnswer,
} from '../scripts/e2e-liar-proxy.mjs';

// The regtest-liar E2E project trusts that each lie changes exactly what it names; here, on fixed answers.
const LISTING = 'a'.repeat(64);
// psbt 0xff | global: one unsigned-tx pair | input 0: a witness-utxo pair (0x01), then a 64-byte tap key sig (0x13).
const PSBT_HEAD = [0x70, 0x73, 0x62, 0x74, 0xff, 0x01, 0x00, 0x02, 0xaa, 0xbb, 0x00, 0x01, 0x01, 0x02, 0xcc, 0xdd];
const SIGNATURE_START = PSBT_HEAD.length + 3;
const SIGNED_PSBT = Buffer.from([...PSBT_HEAD, 0x01, 0x13, 0x40, ...new Array(64).fill(0x5a), 0x00]).toString('base64');
const UNSIGNED_PSBT = Buffer.from([...PSBT_HEAD, 0x00]).toString('base64');
const lotsView = () => ({ height: 120, total: 2, offset: 0, lots: [
  { listingTxid: LISTING, lotIndex: 0, unitPriceSats: 101, priceSats: '1010', valueAtomic: '1000', listedHeight: 110 },
  { listingTxid: LISTING, lotIndex: 1, unitPriceSats: 101, priceSats: '1010', valueAtomic: '1000', listedHeight: 110 },
] });
const scanView = () => ({ height: 120, fromHeight: 100, nextHeight: null, blocks: [
  { height: 100, firstLeafIndex: 0, leafCount: 0, leaves: [], noteRoot: '5', newCommitments: [] },
  { height: 101, firstLeafIndex: 0, leafCount: 2, leaves: ['11', '22'], noteRoot: '77',
    newCommitments: [{ leafIndex: 0, commitment: '11' }, { leafIndex: 1, commitment: '22' }] },
] });

function lie(mode: string, path: string, view: NodeAnswer) {
  const rule = LIES[mode]!;
  expect(rule.path.test(path)).toBe(true);
  return { changed: rule.rewrite(view), view };
}

describe('the lying node proxy', () => {
  it('changes the noteRoot of a scan-commitment answer as well as of every scanned block', () => {
    const commitment = { version: 1, height: 101, hash: 'ab', stateRoot: '9', noteRoot: '77', scanAcc: '5' };
    const { changed, view } = lie('scan-root', '/notes/scan-commitment/101', commitment);
    expect([changed, view.noteRoot, view.scanAcc]).toEqual([true, '78', '5']);
    expect(lie('scan-root', '/notes/scan?fromHeight=100', scanView()).view.blocks.map((block: NodeAnswer) => block.noteRoot))
      .toEqual(['6', '78']);
  });

  it('adds a spendKeyIndex to every claims[].note and changes nothing else (N-2)', () => {
    const view = { height: 120, fromHeight: 100, nextHeight: null, blocks: [
      { height: 100, claims: [{ txid: 'aa', entitlementIds: ['1'], note: { ownerPk: '5', buyerKeyIndex: '3' } }] },
      { height: 101, claims: [] },
    ] };
    const { changed, view: lied } = lie('scan-claim-spend-key-index', '/notes/scan?fromHeight=100', view);
    expect(changed).toBe(true);
    expect(lied.blocks[0].claims[0]).toEqual({ txid: 'aa', entitlementIds: ['1'],
      note: { ownerPk: '5', buyerKeyIndex: '3', spendKeyIndex: '999999' } });
    expect(LIES['scan-claim-spend-key-index']!.path.test('/notes/scan-commitment/100')).toBe(false);
  });

  it('tells the state-proof lies in /buy-proof answers, where the website reads its state proofs', () => {
    for (const mode of ['state-proof-sibling', 'state-proof-stale']) {
      expect(LIES[mode]!.path.test(`/buy-proof/${LISTING}/0?payerScript=00`)).toBe(true);
      expect(LIES[mode]!.path.test('/state-proof?item=nullifiers:1')).toBe(false);
    }
  });

  it('lists itself in the node\'s /nodes answer, once, keeping the height', () => {
    const honest = { height: 130, nodes: [{ stakeId: 's1', apiUrl: 'http://127.0.0.1:4290', lastDigestHeight: 129 }] };
    const listed = JSON.parse(withSelfListed(Buffer.from(JSON.stringify(honest)), 'http://127.0.0.1:4292', 'liar')
      .toString('utf8'));
    expect(listed).toEqual({ height: 130, nodes: [...honest.nodes,
      { stakeId: 'liar', apiUrl: 'http://127.0.0.1:4292', lastDigestHeight: 129 }] });
    const again = withSelfListed(Buffer.from(JSON.stringify(listed)), 'http://127.0.0.1:4292', 'liar');
    expect(JSON.parse(again.toString('utf8')).nodes).toHaveLength(2);
  });

  it('leaves an empty /nodes answer empty, so discovery keeps both configured nodes', () => {
    const empty = Buffer.from(JSON.stringify({ height: 5, nodes: [] }));
    expect(withSelfListed(empty, 'http://127.0.0.1:4292', 'liar')).toBe(empty);
  });

  it('halves every lot price and leaves the lot size alone', () => {
    const { changed, view } = lie('lots-price', '/market/lots?limit=100', lotsView());
    expect([changed, view.height]).toEqual([true, 121]);
    expect(view.lots.map((lot: NodeAnswer) => [lot.unitPriceSats, lot.priceSats, lot.valueAtomic]))
      .toEqual([[50, '505', '1000'], [50, '505', '1000']]);
  });

  it('doubles every lot size, moves the LIST height back five blocks, and drops the first lot', () => {
    expect(lie('lots-size', '/market/lots', lotsView()).view.lots.map((lot: NodeAnswer) => lot.valueAtomic))
      .toEqual(['2000', '2000']);
    expect(lie('lots-listed-height', '/market/lots', lotsView()).view.lots.map((lot: NodeAnswer) => lot.listedHeight))
      .toEqual([105, 105]);
    const omitted = lie('lots-omit', '/market/lots', lotsView()).view;
    expect([omitted.total, omitted.lots.map((lot: NodeAnswer) => lot.lotIndex), omitted.height]).toEqual([1, [1], 121]);
  });

  it('changes the first leaf of the first block that added leaves, or every block\'s note root', () => {
    const leaf = lie('scan-leaf', '/notes/scan?fromHeight=0&limit=144', scanView()).view;
    expect([leaf.blocks[1].leaves, leaf.blocks[1].newCommitments[0].commitment, leaf.blocks[1].noteRoot])
      .toEqual([['12', '22'], '12', '77']);
    const root = lie('scan-root', '/notes/scan?fromHeight=0&limit=144', scanView()).view;
    expect([root.blocks[0].noteRoot, root.blocks[1].noteRoot, root.blocks[1].leaves]).toEqual(['6', '78', ['11', '22']]);
  });

  it('corrupts the first input\'s signature, or swaps two lots\' presignatures', () => {
    const presigs = () => ({ revealTxid: LISTING, presigs: [{ lotIndex: 0, psbt: SIGNED_PSBT },
      { lotIndex: 1, psbt: 'cHNidP8AAg==' }] });
    const corrupt = lie('presigs-corrupt', `/listings/${LISTING}/presigs`, presigs()).view;
    const before = Buffer.from(SIGNED_PSBT, 'base64');
    const after = Buffer.from(corrupt.presigs[0].psbt, 'base64');
    const changedBytes = [...after].flatMap((byte, index) => (byte === before[index] ? [] : [index]));
    expect(changedBytes).toEqual([SIGNATURE_START + 32]);
    expect(corrupt.presigs[1].psbt).toBe('cHNidP8AAg==');
    const swapped = lie('presigs-swap', `/listings/${LISTING}/presigs`, presigs()).view;
    expect(swapped.presigs).toEqual([{ lotIndex: 0, psbt: 'cHNidP8AAg==' }, { lotIndex: 1, psbt: SIGNED_PSBT }]);
  });

  it('refuses to corrupt a presignature that has no signature to change', () => {
    expect(() => flipSignatureByte(UNSIGNED_PSBT)).toThrow('the first input carries no signature');
    expect(() => flipSignatureByte(Buffer.from('nope').toString('base64'))).toThrow('not a PSBT');
  });

  it('reports another root on /status, on /digests/:height (localRoot) or on /status-view', () => {
    const root = 'ab'.repeat(32);
    const altered = `${'ab'.repeat(31)}a0`;
    expect(lie('status-root', '/status', { stateRoot: root }).view.stateRoot).toBe(altered);
    const digests = lie('digest-root', '/digests/140', { height: 140, localRoot: root, digests: [{ stateRoot: root }] });
    expect([digests.view.localRoot, digests.view.digests[0].stateRoot]).toEqual([altered, root]);
    expect(lie('status-view-root', '/status-view', { stateRoot: root }).view.stateRoot).toBe(altered);
    expect(LIES['digest-root']!.rewrite({ height: 140, localRoot: null, digests: [] })).toBe(false);
  });

  it('says when an answer held nothing to lie about, and alters hex and decimal values in their own form', () => {
    expect(LIES['lots-omit']!.rewrite({ total: 0, lots: [] })).toBe(false);
    expect(LIES['scan-leaf']!.rewrite({ blocks: [{ leaves: [] }] })).toBe(false);
    expect(LIES['presigs-swap']!.rewrite({ presigs: [{ lotIndex: 0, psbt: 'x' }] })).toBe(false);
    expect(LIES['lots-price']!.path.test('/status')).toBe(false);
    expect([otherValue('ff10'), otherValue('ff1a'), otherValue('99')]).toEqual(['ff11', 'ff10', '100']);
    expect(() => otherValue('not-a-value')).toThrow('cannot alter not-a-value');
  });

  it('drops every nullifier or mint record, or every block that added no leaf (scan v2 cases 1-3)', () => {
    const records = () => ({ blocks: [
      { height: 100, leafCount: 0, leaves: [], nullifiers: [], mints: [], claims: [] },
      { height: 101, leafCount: 0, leaves: [], nullifiers: ['9', '8'], mints: [{ txid: 'm1' }], claims: [] },
      { height: 102, leafCount: 1, leaves: ['3'], nullifiers: ['7'], mints: [{ txid: 'm2' }], claims: [] },
    ] });
    expect(lie('scan-drop-nullifier', '/notes/scan', records()).view.blocks.map((block: NodeAnswer) => block.nullifiers))
      .toEqual([[], [], []]);
    expect(lie('scan-drop-mint', '/notes/scan', records()).view.blocks.map((block: NodeAnswer) => block.mints))
      .toEqual([[], [], []]);
    expect(lie('scan-skip-block', '/notes/scan', records()).view.blocks.map((block: NodeAnswer) => block.height))
      .toEqual([100, 102]);
  });

  it('changes one hex digit of every ciphertext or payload, keeping its length (case 4)', () => {
    const view = () => ({ blocks: [{ leafCount: 2, leaves: ['1', '2'], payloads: [{ payloadHex: 'aabbcc' }],
      newCommitments: [{ leafIndex: 0, commitment: '1', ciphertextHex: '00ff00ff' },
        { leafIndex: 1, commitment: '2', ciphertextHex: '1111' }] }] });
    expect(lie('scan-ciphertext', '/notes/scan', view()).view.blocks[0].newCommitments
      .map((entry: NodeAnswer) => entry.ciphertextHex)).toEqual(['00ff10ff', '1101']);
    expect(lie('scan-payload', '/notes/scan', view()).view.blocks[0].payloads[0].payloadHex).toBe('aab0cc');
    expect(flipHexCharacter('0000')).toBe('0010');
  });

  it('changes one sibling hash of a BUY state proof (case 6)', () => {
    const proof = { height: 140, items: [{ group: 'upgrade', contentHex: '00' },
      { group: 'lots', siblings: ['aaaa', 'bbbb'] }] };
    expect(lie('proof-sibling', '/buy-proof/abc/0', proof).view.items[1].siblings).toEqual(['aa0a', 'bbbb']);
    expect(LIES['proof-sibling']!.rewrite({ items: [{ group: 'scalars', contentHex: '00' }] })).toBe(false);
  });

  it('reports the lot total one short, claims a truncation, or a view height ten blocks back (case 8)', () => {
    const short = lie('lots-total-low', '/market/lots', lotsView()).view;
    expect([short.total, short.lots.length, short.height]).toEqual([1, 2, 121]);
    const truncated = lie('lots-truncated', '/market/lots', lotsView()).view;
    expect([truncated.total, truncated.lots.map((lot: NodeAnswer) => lot.lotIndex)]).toEqual([2, [0]]);
    expect(lie('lots-low-height', '/market/lots', lotsView()).view.height).toBe(110);
  });
});
