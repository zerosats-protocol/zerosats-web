import { describe, expect, it } from 'vitest';
import { findReferrerRecord, isReferrerTable } from '../src/referral/referrer-record';

const OWNER = '123456789';
const RECORD = { eligible: true, payoutScriptHex: `5120${'ab'.repeat(32)}` };

describe('referrer record lookup', () => {
  it('finds the same record in a Map and in a plain object keyed by owner', () => {
    expect(findReferrerRecord(new Map([[OWNER, RECORD]]), OWNER)).toBe(RECORD);
    expect(findReferrerRecord({ [OWNER]: RECORD }, OWNER)).toBe(RECORD);
  });

  it('returns undefined for a missing owner, a missing table or a non-object record', () => {
    expect(findReferrerRecord(new Map([[OWNER, RECORD]]), '987')).toBeUndefined();
    expect(findReferrerRecord(undefined, OWNER)).toBeUndefined();
    expect(findReferrerRecord(null, OWNER)).toBeUndefined();
    expect(findReferrerRecord({ [OWNER]: 'eligible' }, OWNER)).toBeUndefined();
  });

  it('reads only own keys of a plain object, never its prototype', () => {
    expect(findReferrerRecord({}, '__proto__')).toBeUndefined();
    expect(findReferrerRecord({}, 'constructor')).toBeUndefined();
  });

  it('accepts a Map or an object as a referrer table and rejects other values', () => {
    expect([new Map(), {}, null, undefined, 'table', 7].map(isReferrerTable))
      .toEqual([true, true, false, false, false, false]);
  });
});
