import { minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';

// The first rule version the linked validator has no table row for: what "a version this page cannot build for"
// means in these tests, whichever validator the page is pinned to (3 before validator 4c4694322, which implements
// rule version 3).
export const UNSUPPORTED_RULE_VERSION = (() => {
  for (let version = 1; version < 1_000; version += 1) {
    try {
      minLotPriceSatsForRuleVersion(version);
    } catch {
      return version;
    }
  }
  throw new Error('the validator reports a table row for every rule version below 1,000');
})();
