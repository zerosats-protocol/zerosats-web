import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CURRENT_V2, OUTDATED_V1, ROOT_A, ROOT_B, fakeNodes, freshFakeNodes, hold, nodeAnswers, preUpgradeNodeAnswers,
} from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const asResult = <T>(promise: Promise<T>) => promise.then((value) => ({ value }), (error) => ({ code: error.code }));
const urls = (result: { value: { nodes: Array<{ url: string }> } } | { code: unknown }) => ('value' in result
  ? result.value.nodes.map((node) => node.url) : result);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Fable review 2026-11-25, C2 and C3: the display check stops waiting 1 s after the first answer. A fast node that
// the exclusion rules then leave out started that second, so the slower current node was dropped and the page showed
// itself offline (C2), or a node built before rule version 2 was the only node compared (C3).
describe('the display check waits for a node its own answer keeps in', () => {
  it('does not stop waiting for a fast OUTDATED node: it shows the slower current node (C2)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({
      'node-1.test': nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: OUTDATED_V1 }),
      'node-2.test': nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2 }),
    });
    const ds = await import('../src/api/node-data-source');
    const openNode2 = hold((host) => host === 'node-2.test');
    setTimeout(openNode2, 1_500);
    const display = asResult(ds.getAgreeingNodesForDisplay());
    await vi.advanceTimersByTimeAsync(1_500);
    const result = await display;
    expect(urls(result)).toEqual(['http://node-2.test']);
    expect(ds.getNodeWarnings()).toEqual([{ url: 'http://node-1.test', code: 'NODE_OUTDATED' }]);
  });

  it('does not show a fast node built before rule version 2 alone; it waits for the current node (C3)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({
      'node-1.test': preUpgradeNodeAnswers(ROOT_B),
      'node-2.test': nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2 }),
    });
    const ds = await import('../src/api/node-data-source');
    const openNode2 = hold((host) => host === 'node-2.test');
    setTimeout(openNode2, 1_500);
    const display = asResult(ds.getAgreeingNodesForDisplay());
    await vi.advanceTimersByTimeAsync(1_500);
    expect(urls(await display)).toEqual(['http://node-2.test']);
    expect(ds.getNodeWarnings()).toEqual([{ url: 'http://node-1.test', code: 'NODE_OUTDATED' }]);
  });

  it('still stops waiting 1 s after a current node answers, and says how many nodes it compared', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({
      'node-1.test': nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2 }),
      'node-2.test': preUpgradeNodeAnswers(ROOT_B),
    });
    const ds = await import('../src/api/node-data-source');
    hold((host) => host === 'node-2.test');
    const display = asResult(ds.getAgreeingNodesForDisplay());
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await display;
    expect(urls(result)).toEqual(['http://node-1.test']);
    expect(result).toMatchObject({ value: { configuredCount: 2 } });
    expect(ds.getNodeWarnings()).toEqual([{ url: 'http://node-2.test', code: 'NODE_SLOW' }]);
  });

  it('uses a node built before rule version 2 when it is the only node that answers, as the full check does', async () => {
    freshFakeNodes({
      'node-1.test': preUpgradeNodeAnswers(ROOT_A),
      'node-2.test': nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2 }),
    });
    fakeNodes.failing = (host) => host === 'node-2.test';
    const ds = await import('../src/api/node-data-source');
    expect(urls(await asResult(ds.getAgreeingNodesForDisplay()))).toEqual(['http://node-1.test']);
    expect(urls(await asResult(ds.getAgreeingNodesForWallet()))).toEqual(['http://node-1.test']);
  });
});

describe('the note that the data was checked against fewer nodes than asked', () => {
  it('shows "1 of 2" while a node is left out of the display check, and nothing once all are compared', async () => {
    const { DisplayNodeCoverage } = await import('../src/components/DisplayNodeCoverage');
    const { getMessage, loadLocale } = await import('../src/i18n');
    await loadLocale('zh-CN');
    const t = (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
      .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage('zh-CN', key));
    const note = DisplayNodeCoverage({ nodes: { compared: 1, configured: 2 }, t });
    expect(note?.props.children).toBe('这些数据只与 2 个节点中的 1 个核对过，其余节点较慢、没有应答或被排除。发起交易时仍会与所有节点核对。');
    expect(DisplayNodeCoverage({ nodes: { compared: 2, configured: 2 }, t })).toBeNull();
    expect(DisplayNodeCoverage({ nodes: undefined, t })).toBeNull();
  });
});
