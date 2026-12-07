import { describe, expect, it } from 'vitest';
import { countedDelivery, presignNodeCounts } from '../src/market/presign-node-counts';

const TXID = 'ab'.repeat(32);
// A node's /status view listing one LIST with the given lots.
function statusView(lots: Array<{ lotIndex: number; status: string; presigned: boolean }>) {
  return { market: { listings: [{ id: TXID, lots }] } };
}
const both = { answered: 2, silent: [] };

describe('presign node counts', () => {
  it('counts, per open lot, the agreeing nodes that hold its presignature', () => {
    expect(presignNodeCounts([
      statusView([{ lotIndex: 0, status: 'open', presigned: true }, { lotIndex: 1, status: 'open', presigned: true },
        { lotIndex: 2, status: 'filled', presigned: false }]),
      statusView([{ lotIndex: 0, status: 'open', presigned: false }, { lotIndex: 1, status: 'open', presigned: true },
        { lotIndex: 2, status: 'filled', presigned: false }]),
    ], [])).toEqual({
      [`${TXID}:0`]: { presigned: 1, nodes: 2, ...both }, [`${TXID}:1`]: { presigned: 2, nodes: 2, ...both },
    });
  });

  it('counts a node that answered without listing an open lot as lacking its presignature', () => {
    const views = [statusView([{ lotIndex: 0, status: 'open', presigned: true }]), { market: { listings: [] } }];
    expect(presignNodeCounts(views, []))
      .toEqual({ [`${TXID}:0`]: { presigned: 1, nodes: 2, ...both } });
  });

  // Fable fourth review 2026-11-29 L-2: one of two nodes silent read as 1/1.
  it('counts out of the configured nodes and names the one that did not answer', () => {
    expect(presignNodeCounts([statusView([{ lotIndex: 0, status: 'open', presigned: true }])],
      ['https://198.51.100.2:8443']))
      .toEqual({ [`${TXID}:0`]: { presigned: 1, nodes: 2, answered: 1, silent: ['198.51.100.2:8443'] } });
  });
});

// Retry only when a node that answered lacks the presignature.
describe('what a lot shows from the node counts', () => {
  it.each([
    [{ presigned: 2, nodes: 2, ...both }, true, 'delivered'],
    [{ presigned: 1, nodes: 2, answered: 1, silent: ['node-b'] }, true, 'silent'],
    [{ presigned: 1, nodes: 2, ...both }, true, 'partial'],
    [{ presigned: 1, nodes: 2, ...both }, false, 'partialElsewhere'],
    [{ presigned: 0, nodes: 2, answered: 1, silent: ['node-b'] }, true, 'waiting'],
    [{ presigned: 0, nodes: 2, ...both }, false, 'missing'],
  ])('%o with the browser holding it (%s) reads %s', (counts, queued, expected) => {
    expect(countedDelivery(counts, queued)).toBe(expected);
  });
});

// Fable review 16, M-1: the nodes that judged the presignature invalid (the queue's invalidOn).
describe('what a lot a node judged invalid shows', () => {
  it('names the node on a lot another holds, and is invalid when every answering node judged it so', () => {
    expect(countedDelivery({ presigned: 1, nodes: 2, ...both }, true, ['a'])).toBe('partialRejected');
    expect(countedDelivery({ presigned: 0, nodes: 2, ...both }, true, ['a', 'b'])).toBe('invalid');
    expect(countedDelivery({ presigned: 0, nodes: 2, ...both }, true, ['a'])).toBe('waiting');
  });
});

