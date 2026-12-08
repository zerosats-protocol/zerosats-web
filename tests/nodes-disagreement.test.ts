import { describe, expect, it } from 'vitest';
import { isNodesDisagreement, recordsReadFailureKey } from '../src/wallet/nodes-disagreement';

// Next-version item 5: the Claim page tells nodes that disagree from records it could not read.
describe('a read that failed because the nodes disagree', () => {
  it('is a disagreement of the note root, the chain digests or the state roots, and nothing else', () => {
    for (const code of ['NOTE_ROOT_NOT_AGREED', 'NODE_DISAGREEMENT', 'NODE_STATE_ROOT_MISMATCH']) {
      expect(isNodesDisagreement(Object.assign(new Error('x'), { code })), code).toBe(true);
    }
    const others = [{ code: 'TIMEOUT' }, { code: 'OFFLINE' }, new Error('x'), null, undefined, 'NODE_DISAGREEMENT'];
    for (const error of others) {
      expect(isNodesDisagreement(error)).toBe(false);
    }
  });

  it('gives the Claim page "the nodes disagree" for it, and "could not be read" otherwise', () => {
    expect(recordsReadFailureKey({ code: 'NODE_DISAGREEMENT' })).toBe('errors.nodesDisagree');
    expect(recordsReadFailureKey({ code: 'TIMEOUT' })).toBe('errors.noteScanUnavailable');
  });
});
