import { vi } from 'vitest';
import { nodeParamsView } from './node-params-view';
import recordedStatus from '../fixtures/node-api-regtest/status.json';

// A fetch stub for node-data-source tests with two or more nodes, each answering from its own table. A request that
// matches a gate waits until the gate opens (a node that has not answered yet); a failing rule makes it throw like a
// dropped connection.
export const HEIGHT = 10;
export const ROOT_A = 'ab'.repeat(32);
export const ROOT_B = 'cd'.repeat(32);
type Answers = Record<string, unknown>;

export const CURRENT_V2 = { status: 'CURRENT', runningVersion: 2, quietPeriod: false, lockedUpgrade: { V: 2, H: 5 },
  requiredUpgrade: null };
export const OUTDATED_V1 = { status: 'OUTDATED', runningVersion: 1, quietPeriod: false, lockedUpgrade: { V: 2, H: 5 },
  requiredUpgrade: { V: 2, H: 5, ruleHash: 'ee'.repeat(32) } };

export function nodeAnswers(root: string | null, status: Record<string, unknown> = {}): Answers {
  return {
    '/nodes': [],
    '/status': { ...recordedStatus, network: 'regtest', height: HEIGHT, ...status },
    '/params': nodeParamsView(),
    '/market/lots': { height: HEIGHT, total: 0, offset: 0, lots: [] },
    [`/digests/${HEIGHT}`]: { height: HEIGHT, localRoot: root, digests: [] },
  };
}

// A node built before rule version 2: /status has no upgrade field.
export function preUpgradeNodeAnswers(root: string): Answers {
  const status: Record<string, unknown> = { ...recordedStatus, network: 'regtest', height: HEIGHT, ruleVersion: 1 };
  delete status.upgrade;
  return { ...nodeAnswers(root), '/status': status };
}

export const fakeNodes = {
  byHost: {} as Record<string, Answers>,
  requested: [] as string[],
  gates: [] as Array<{ matches: (host: string, path: string) => boolean; opened: Promise<void> }>,
  failing: (_host: string, _path: string) => false,
};

export function hold(matches: (host: string, path: string) => boolean): () => void {
  let open: () => void = () => undefined;
  fakeNodes.gates.push({ matches, opened: new Promise<void>((resolve) => {
    open = resolve;
  }) });
  return open;
}

async function answer(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input));
  fakeNodes.requested.push(`${url.host} ${url.pathname}`);
  await Promise.all(fakeNodes.gates.filter((gate) => gate.matches(url.host, url.pathname))
    .map((gate) => gate.opened));
  if (fakeNodes.failing(url.host, url.pathname)) throw new TypeError('network down');
  return new Response(JSON.stringify(fakeNodes.byHost[url.host][url.pathname]));
}

export function freshFakeNodes(byHost: Record<string, Answers>): void {
  vi.resetModules();
  fakeNodes.byHost = byHost;
  fakeNodes.requested = [];
  fakeNodes.gates = [];
  fakeNodes.failing = () => false;
  vi.stubGlobal('fetch', vi.fn(answer));
}

export function requestsTo(host: string, path: string): number {
  return fakeNodes.requested.filter((request) => request === `${host} ${path}`).length;
}
