import { describe, expect, it } from 'vitest';
import type { NodeApiClient } from '../src/api/node-client';
import { agreedRawStatusView } from '../src/wallet/tx-backend';
import { walletStatusView } from '../src/wallet/wallet-status-view';

// /status-view as a cbb749bb4 node sends it: the chain state plus the rule state every wallet builder reads.
function raw(ruleVersion: number, quietPeriod: boolean, stateRoot = '7') {
  return {
    version: 1, network: 'regtest', height: 5, stateRoot, mint: { mintStartHeight: 0 }, market: {}, nodes: {},
    referrers: [], referralBindings: [], ruleVersion, upgrade: { status: 'CURRENT', quietPeriod },
  };
}
const clients = (...views: ReturnType<typeof raw>[]) => views.map((view) => ({
  statusViewRaw: async () => view,
})) as unknown as NodeApiClient[];

describe('the status view the builders read agrees on the rule state, not only on the root', () => {
  it('takes the rule version and quiet period two thirds of the compared nodes report', async () => {
    const view = await agreedRawStatusView(clients(raw(2, false), raw(2, false), raw(1, false)));
    expect([view.stateRoot, (view as { ruleVersion?: number }).ruleVersion]).toEqual(['7', 2]);
  });

  it('builds nothing when nodes with the same root report different rule states', async () => {
    await expect(agreedRawStatusView(clients(raw(2, false), raw(1, false))))
      .rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    await expect(agreedRawStatusView(clients(raw(1, true), raw(1, false))))
      .rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
  });

  it('hands ruleVersion and upgrade on to the builders\' statusView', () => {
    const view = walletStatusView(raw(2, true) as never, 'regtest');
    expect([view.ruleVersion, view.upgrade]).toEqual([2, { status: 'CURRENT', quietPeriod: true }]);
  });
});
