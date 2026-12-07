import { describe, expect, it } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import { NodeApiClient } from '../src/api/node-client';
import { NodePool } from '../src/api/node-pool';
import { agreedMinimumLotSats } from '../src/wallet/node-market-validation';
import { agreedRuleState } from '../src/wallet/payload-rule-version';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { UNSUPPORTED_RULE_VERSION } from './helpers/unsupported-rule-version';

const paramsView = nodeParamsView();
const configuredOrder = (count: number) => Array.from({ length: count }, (_value, index) => index);

// Like a real node: /status carries the rule version, /status-view does not (the regtest e2e LIST once failed with
// LIST_RULE_VERSION_UNAVAILABLE when the builder read it from /status-view).
function nodeClient(url: string, ruleVersion: number | null) {
  return new NodeApiClient(url, {
    fetcher: async (input) => {
      if (ruleVersion === null) throw new TypeError('network');
      const path = new URL(String(input)).pathname;
      const body = path === '/status'
        ? { network: 'regtest', height: 10, ruleVersion, stateRoot: 'a'.repeat(64), market: null,
          protocol: recordedStatus.protocol, stats: recordedStatus.stats, syncStoppedAtHeight: null }
        : path === '/params' ? paramsView : { height: 10, stateRoot: 'a'.repeat(64) };
      return new Response(JSON.stringify(body), { status: 200 });
    },
    retryDelaysMs: [],
  });
}

async function admittedNodes(...ruleVersions: (number | null)[]) {
  const pool = new NodePool(ruleVersions.map((version, index) => nodeClient(`http://node-${index}.test`, version)),
    'regtest', configuredOrder);
  return (await pool.checkEachNode()).nodes;
}

describe('LIST minimum lot price from the agreed nodes\' rule version', () => {
  it('reads 100,000 sats for rule version 1 from the /status that admitted the nodes', async () => {
    const nodes = await admittedNodes(1, 1);
    expect(nodes.map((node) => node.ruleVersion)).toEqual([1, 1]);
    expect(agreedMinimumLotSats(agreedRuleState(nodes).ruleVersion)).toBe(100_000n);
  });

  it('still lists when one node is down and the others agree on the version', async () => {
    const nodes = await admittedNodes(1, null, 1);
    expect(nodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-2.test']);
    expect(agreedMinimumLotSats(agreedRuleState(nodes).ruleVersion)).toBe(100_000n);
  });

  it('refuses to build when there is no agreed node to read a version from', () => {
    expect(() => agreedRuleState([])).toThrow(expect.objectContaining({ code: 'RULE_VERSION_UNAVAILABLE' }));
  });

  it('refuses to build when no two thirds of the agreeing nodes report one rule version', () => {
    expect(() => agreedRuleState([{ ruleVersion: 1, upgrade: null }, { ruleVersion: 2, upgrade: null }]))
      .toThrow(expect.objectContaining({ code: 'RULE_VERSION_DISAGREEMENT' }));
  });

  it('reads the same 100,000 sats for rule version 2, which changes no number', () => {
    expect(agreedMinimumLotSats(2)).toBe(100_000n);
  });

  it('refuses to build on a rule version this page does not know', () => {
    expect(() => agreedMinimumLotSats(UNSUPPORTED_RULE_VERSION))
      .toThrow(expect.objectContaining({ code: 'LIST_RULE_VERSION_UNSUPPORTED' }));
  });
});
