import { describe, expect, it } from 'vitest';
import type { NodeApiClient } from '../src/api/node-client';
import { nodeAgreement } from '../src/wallet/payload-rule-version';
import { NodeTxBackend } from '../src/wallet/tx-backend';

const raw = {
  version: 1, network: 'regtest', height: 5, stateRoot: '7', mint: { mintStartHeight: 0 }, market: {}, nodes: {},
  referrers: [], referralBindings: [], ruleVersion: 2, upgrade: { status: 'CURRENT', quietPeriod: false },
};
const node = { url: 'http://node-0.test', statusViewRaw: async () => raw } as unknown as NodeApiClient;
const wallet = {} as never;

describe('the statusView this page hands to the builders', () => {
  it('carries the node agreement, so the validator\'s trading builders check it too', async () => {
    const backend = new NodeTxBackend({ network: 'regtest', nodes: [node], wallet, account: { address: 'a' } as never,
      agreement: nodeAgreement(3, 1) });
    expect((await backend.statusView()).agreement).toEqual({ askedNodes: 3, comparedNodes: 1, tradeable: false });
  });

  it('is tradeable for one node of one, and for two compared of three', () => {
    expect(nodeAgreement(1, 1).tradeable).toBe(true);
    expect(nodeAgreement(3, 2).tradeable).toBe(true);
    expect(nodeAgreement(2, 1).tradeable).toBe(false);
  });
});
