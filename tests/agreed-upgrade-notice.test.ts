import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_V2, ROOT_A, freshFakeNodes, hold, nodeAnswers } from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const locked = (V: number, H: number, quietPeriod = false) => nodeAnswers(ROOT_A, {
  ruleVersion: 2, upgrade: { ...CURRENT_V2, lockedUpgrade: { V, H }, quietPeriod },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// B6 (Fable review 2026-11-25): the notice above every page about a locked rule upgrade came from the one node the
// snapshot was read from, so a single node could announce an upgrade or a quiet period on its own.
describe('the rule upgrade notice above every page', () => {
  it('shows the locked upgrade every agreeing node reports, at their compared height', async () => {
    freshFakeNodes({ 'node-1.test': locked(3, 900), 'node-2.test': locked(3, 900) });
    const { readAgreedUpgradeNotice } = await import('../src/api/agreed-upgrade-notice');
    await expect(readAgreedUpgradeNotice()).resolves.toEqual({
      upgrade: { lockedUpgrade: { V: 3, H: 900 }, quietPeriod: false }, height: 10,
    });
  });

  it('shows nothing a single node reports on its own: one of two is not two thirds', async () => {
    freshFakeNodes({ 'node-1.test': locked(3, 900, true), 'node-2.test': locked(3, 900) });
    const { readAgreedUpgradeNotice } = await import('../src/api/agreed-upgrade-notice');
    await expect(readAgreedUpgradeNotice()).resolves.toBeNull();
  });

  it('waits for the slow node instead of taking the fast node\'s word', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({ 'node-1.test': locked(3, 900, true), 'node-2.test': locked(3, 900) });
    const openNode2 = hold((host) => host === 'node-2.test');
    const { readAgreedUpgradeNotice } = await import('../src/api/agreed-upgrade-notice');
    let settled = false;
    const notice = readAgreedUpgradeNotice().finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(settled).toBe(false);
    openNode2();
    await expect(notice).resolves.toBeNull();
  });
});
