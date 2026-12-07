import { describe, expect, it } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import { NodeApiClient } from '../src/api/node-client';
import { NodePool } from '../src/api/node-pool';
import { referenceRuleVersion, type NodeUpgradeView } from '../src/api/node-upgrade';
import { agreedRawStatusView } from '../src/wallet/tx-backend';
import { agreedRuleState, checkPayloadRules } from '../src/wallet/payload-rule-version';
import { getMessage, loadLocale } from '../src/i18n';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { UNSUPPORTED_RULE_VERSION } from './helpers/unsupported-rule-version';

const ROOT = 'a'.repeat(64);
const HEIGHT = 336_000;
const configuredOrder = (count: number) => Array.from({ length: count }, (_value, index) => index);
// A rule version 2 node (validator 4f68efee0) once the upgrade locked at H = 336,000 is active.
const V2: NodeUpgradeView = {
  runningVersion: 2, status: 'CURRENT', requiredUpgrade: null, lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false,
};

type FakeNode = { ruleVersion: number; upgrade?: NodeUpgradeView };
// What a cbb749bb4 node refuses once it is OUTDATED (F5b): /status, /params, /fees and /nodes stay open.
const REFUSED_WHEN_OUTDATED = ['/status-view', '/market/lots', '/market/price', '/digests'];

// A node that answers /status, /params and /digests; `requested` collects every path asked of it.
function client(url: string, fake: FakeNode, requested: string[]) {
  return new NodeApiClient(url, {
    fetcher: async (input) => {
      const path = new URL(String(input)).pathname;
      requested.push(`${url}${path}`);
      if (fake.upgrade?.status === 'OUTDATED' && REFUSED_WHEN_OUTDATED.some((prefix) => path.startsWith(prefix))) {
        return new Response(JSON.stringify({ error: { code: 'NODE_OUTDATED', message: 'upgrade the node' } }),
          { status: 503 });
      }
      const body = path === '/status'
        ? { network: 'regtest', height: HEIGHT, ruleVersion: fake.ruleVersion, stateRoot: ROOT, market: null,
          protocol: recordedStatus.protocol, stats: recordedStatus.stats, syncStoppedAtHeight: null,
          ...(fake.upgrade ? { upgrade: { ...fake.upgrade, proposals: [] } } : {}) }
        : path === '/params' ? nodeParamsView()
          : path === '/status-view' ? { version: 1, network: 'regtest', height: HEIGHT, stateRoot: ROOT,
            ruleVersion: fake.ruleVersion, upgrade: { status: 'CURRENT', quietPeriod: false } }
            : { height: HEIGHT, localRoot: ROOT, digests: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    },
    retryDelaysMs: [],
  });
}

async function check(...fakes: FakeNode[]) {
  const requested: string[] = [];
  const pool = new NodePool(fakes.map((fake, index) => client(`http://node-${index}.test`, fake, requested)),
    'regtest', configuredOrder);
  const checked = await pool.checkEachNode();
  const agreed = await pool.compareDigests(checked.nodes);
  return { checked, agreed, requested };
}

describe('OUTDATED nodes take no part in the agreement check or in trading', () => {
  it('leaves out a node built before rule version 2 once the others report rule version 2', async () => {
    const { checked, agreed, requested } = await check({ ruleVersion: 2, upgrade: V2 }, { ruleVersion: 2, upgrade: V2 },
      { ruleVersion: 1 });
    expect(checked.nodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-1.test']);
    expect(checked.warnings).toEqual([{ url: 'http://node-2.test', code: 'NODE_OUTDATED' }]);
    expect(agreed.acceptedNodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-1.test']);
    // Its digest is never read, so its root cannot count for or against the others.
    expect(requested.filter((path) => path.startsWith('http://node-2.test/digests'))).toEqual([]);
    expect(agreed.acceptedNodes.map((node) => node.ruleVersion)).toEqual([2, 2]);
  });

  it('keeps nodes built before rule version 2 while no node has the upgrade view, and drops them once one has',
    async () => {
      const alone = await check({ ruleVersion: 1 }, { ruleVersion: 1 });
      expect(alone.checked.nodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-1.test']);
      expect(alone.checked.warnings).toEqual([]);
      // Such a node serves no rule state for the builders (/status-view without ruleVersion), even before H.
      const locked = { ...V2, lockedUpgrade: { V: 2, H: 340_000 } };
      const { checked } = await check({ ruleVersion: 1, upgrade: locked }, { ruleVersion: 1 });
      expect(checked.nodes.map((node) => node.url)).toEqual(['http://node-0.test']);
      expect(checked.warnings).toEqual([{ url: 'http://node-1.test', code: 'NODE_OUTDATED' }]);
    });

  it('keeps UPGRADE_REQUIRED nodes in the comparison, so one node claiming CURRENT is never trusted alone (R2)',
    async () => {
      const behind: NodeUpgradeView = { ...V2, status: 'UPGRADE_REQUIRED', lockedUpgrade: { V: 3, H: 340_000 },
        requiredUpgrade: { V: 3, H: 340_000, ruleHash: 'ab'.repeat(32) } };
      const claimsCurrent = { ...V2, lockedUpgrade: { V: 3, H: 340_000 } };
      const { checked, agreed } = await check({ ruleVersion: 2, upgrade: behind },
        { ruleVersion: 2, upgrade: claimsCurrent }, { ruleVersion: 2, upgrade: behind });
      expect(checked.warnings).toEqual([]);
      expect(agreed.acceptedNodes.map((node) => node.url))
        .toEqual(['http://node-0.test', 'http://node-1.test', 'http://node-2.test']);
      // Reads go on with all three; trading waits until the nodes have the upgrade (NODE_UPGRADE_REQUIRED).
      expect(agreedRuleState(agreed.acceptedNodes).status).toBe('UPGRADE_REQUIRED');
    });

  it('keeps a node built before rule version 2 while no node is CURRENT, as the validator wallet API does', async () => {
    const behind: NodeUpgradeView = { ...V2, lockedUpgrade: { V: 2, H: 340_000 }, status: 'UPGRADE_REQUIRED',
      runningVersion: 1, requiredUpgrade: { V: 2, H: 340_000, ruleHash: 'ab'.repeat(32) } };
    const { checked } = await check({ ruleVersion: 1, upgrade: behind }, { ruleVersion: 1 });
    expect(checked.nodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-1.test']);
    expect(checked.warnings).toEqual([]);
  });

  it('leaves out a node that says it is OUTDATED, or that runs a lower version than the network', async () => {
    const outdated = { ...V2, runningVersion: 1, status: 'OUTDATED' as const };
    // Four of the six nodes report version 2: that is the network's version (two thirds).
    const { checked } = await check({ ruleVersion: 2, upgrade: V2 }, { ruleVersion: 2, upgrade: V2 },
      { ruleVersion: 1, upgrade: outdated }, { ruleVersion: 2, upgrade: V2 }, { ruleVersion: 2, upgrade: V2 },
      { ruleVersion: 1, upgrade: { ...V2, runningVersion: 1 } });
    expect(checked.nodes.map((node) => node.url))
      .toEqual(['http://node-0.test', 'http://node-1.test', 'http://node-3.test', 'http://node-4.test']);
    expect(checked.warnings).toEqual([
      { url: 'http://node-2.test', code: 'NODE_OUTDATED' }, { url: 'http://node-5.test', code: 'NODE_OUTDATED' },
    ]);
  });

  it('leaves out a node on a rule version this page cannot build for, and says why', async () => {
    const { checked } = await check({ ruleVersion: 2, upgrade: V2 }, { ruleVersion: UNSUPPORTED_RULE_VERSION,
      upgrade: { ...V2, runningVersion: UNSUPPORTED_RULE_VERSION } });
    expect(checked.nodes.map((node) => node.url)).toEqual(['http://node-0.test']);
    expect(checked.warnings).toEqual([{ url: 'http://node-1.test', code: 'RULE_VERSION_UNSUPPORTED' }]);
  });
});

describe('a node that overstates the rule version (Fable review round 5, W1)', () => {
  it('cannot get the honest nodes left out: the reference version is the two-thirds one', async () => {
    // The honest nodes run version 1 software and report version 1; the liar claims version 2 is active. With the
    // highest reported version as the reference, both honest nodes were left out and the liar was kept alone.
    const honest: NodeUpgradeView = { ...V2, runningVersion: 1, lockedUpgrade: null };
    const { checked, agreed } = await check({ ruleVersion: 1, upgrade: honest }, { ruleVersion: 2, upgrade: V2 },
      { ruleVersion: 1, upgrade: honest });
    expect(checked.warnings).toEqual([]);
    expect(agreed.acceptedNodes.map((node) => node.url))
      .toEqual(['http://node-0.test', 'http://node-1.test', 'http://node-2.test']);
    expect(agreedRuleState(agreed.acceptedNodes).ruleVersion).toBe(1);
  });

  it('takes the version two thirds report, else the lowest one', () => {
    expect(referenceRuleVersion([])).toBe(1);
    expect(referenceRuleVersion([1, 2, 1])).toBe(1);
    expect(referenceRuleVersion([2, 2, 1])).toBe(2);
    expect(referenceRuleVersion([2, 1])).toBe(1);
    expect(referenceRuleVersion([2, 2])).toBe(2);
  });
});

describe('a node that does not answer at all (Fable review round 5, W2b)', () => {
  it('is not counted: the other node is used alone, trades included, as accepted when node 2 was added', async () => {
    const requested: string[] = [];
    const offline = new NodeApiClient('http://node-1.test', {
      fetcher: async () => { throw new TypeError('Failed to fetch'); },
      retryDelaysMs: [],
    });
    const pool = new NodePool([client('http://node-0.test', { ruleVersion: 2, upgrade: V2 }, requested), offline],
      'regtest', configuredOrder);
    const checked = await pool.checkEachNode();
    expect(checked.warnings.map((warning) => warning.url)).toEqual(['http://node-1.test']);
    expect(checked.answeredCount).toBe(1);
    const agreed = await pool.compareDigests(checked.nodes);
    expect(agreed.acceptedNodes.map((node) => node.url)).toEqual(['http://node-0.test']);
    expect(checkPayloadRules(agreed.acceptedNodes, 'BUY', checked.answeredCount).ruleVersion).toBe(2);
  });
});

describe('one OUTDATED node among three', () => {
  it('is left out cleanly: the other two agree, and it is never asked for anything it refuses', async () => {
    const outdated = { ...V2, runningVersion: 1, status: 'OUTDATED' as const };
    const { agreed, requested } = await check({ ruleVersion: 2, upgrade: V2 }, { ruleVersion: 1, upgrade: outdated },
      { ruleVersion: 2, upgrade: V2 });
    expect(agreed.writesPaused).toBe(false);
    expect(agreed.acceptedNodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-2.test']);
    const view = await agreedRawStatusView(agreed.acceptedNodes.map((node) => node.client));
    expect((view as { ruleVersion?: number }).ruleVersion).toBe(2);
    expect(requested.filter((path) => path.startsWith('http://node-1.test')).sort())
      .toEqual(['http://node-1.test/params', 'http://node-1.test/status']);
  });
});

describe('a node answering 503 NODE_OUTDATED or UPGRADE_QUIET_PERIOD', () => {
  it('is asked once, not retried, and not reported offline', async () => {
    let calls = 0;
    const outdated = new NodeApiClient('http://node-0.test', {
      fetcher: async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: { code: 'NODE_OUTDATED', message: 'upgrade the node' } }),
          { status: 503 });
      },
      retryDelaysMs: [1, 1, 1],
    });
    await expect(outdated.relayTransaction('00'.repeat(60))).rejects.toMatchObject({ code: 'NODE_OUTDATED' });
    expect(calls).toBe(1);
    expect(outdated.isOffline).toBe(false);
  });

  it('refuses a trade in the quiet period (503) or for the wrong rule version (422) at once, with readable copy',
    async () => {
      await loadLocale('zh-CN');
      for (const [status, code] of [[503, 'UPGRADE_QUIET_PERIOD'], [422, 'RULE_VERSION_MISMATCH']] as const) {
        let calls = 0;
        const relay = new NodeApiClient('http://node-0.test', {
          fetcher: async () => {
            calls += 1;
            return new Response(JSON.stringify({ error: { code, message: 'refused' } }), { status });
          },
          retryDelaysMs: [1, 1, 1],
        });
        await expect(relay.relayTransaction('00'.repeat(60))).rejects.toMatchObject({ code });
        expect(calls, code).toBe(1);
      }
      expect(getMessage('zh-CN', getWalletErrorMessageKey('RULE_VERSION_MISMATCH') as string))
        .toBe('节点拒绝了这笔交易：它按另一个规则版本构建，而下一个区块用的是新版本（规则升级那一刻可能这样）。交易没有发出。请刷新页面后重试。');
      expect(getMessage('en', getWalletErrorMessageKey('UPGRADE_QUIET_PERIOD') as string))
        .toContain('Listing, buying and transfers are paused');
    });
});

// The v3 upgrade (validator 4c4694322): a node still on rule version 2 is outdated once v3 is the network's version.
describe('a node left on rule version 2 after v3 is active', () => {
  it('is left out once two thirds of the nodes report version 3', async () => {
    const V3: NodeUpgradeView = { ...V2, runningVersion: 3, lockedUpgrade: { V: 3, H: 340_000 } };
    const stale = { ...V2, lockedUpgrade: { V: 3, H: 340_000 }, status: 'OUTDATED' as const };
    const { checked } = await check({ ruleVersion: 3, upgrade: V3 }, { ruleVersion: 3, upgrade: V3 },
      { ruleVersion: 2, upgrade: stale });
    expect(checked.nodes.map((node) => node.url)).toEqual(['http://node-0.test', 'http://node-1.test']);
    expect(checked.warnings).toEqual([{ url: 'http://node-2.test', code: 'NODE_OUTDATED' }]);
  });
});
