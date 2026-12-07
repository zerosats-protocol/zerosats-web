import { describe, expect, it } from 'vitest';
import { uploadableLots } from '../src/wallet/resume-presign-delivery';

// Fable review 16, M-1: Retry uploads only what an answering node lacks and still takes (missingOnNode).
describe('the lots a Retry would upload', () => {
  const txid = '78'.repeat(32);
  const statusView = { market: { listings: [{ id: txid, lots: [
    { lotIndex: 0, status: 'open', presigned: false }, { lotIndex: 1, status: 'open', presigned: false },
    { lotIndex: 2, status: 'open', presigned: true },
  ] }] } };
  it('leaves out a lot the lacking node judged invalid, and one it already holds', () => {
    const pending = [{ revealTxid: txid, presigns: [
      { lotIndex: 0, psbt: 'p', invalidOn: ['https://b.test'] }, { lotIndex: 1, psbt: 'p' }, { lotIndex: 2, psbt: 'p' },
    ] }];
    expect(uploadableLots(pending, [{ nodeUrl: 'https://b.test', statusView }])).toEqual({ [`${txid}:1`]: true });
  });
});
