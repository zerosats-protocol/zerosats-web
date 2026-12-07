import { describe, expect, it } from 'vitest';
import { walletStatusView } from '../src/wallet/wallet-status-view';

// The smallest raw view a node could send: version 1, empty chain state.
const raw = {
  version: 1,
  network: 'regtest',
  height: 5,
  stateRoot: '0',
  mint: { mintStartHeight: 0 },
  market: {},
  nodes: {},
  referrers: [['77', { payoutScriptHex: '0014aa' }]],
  referralBindings: [],
} as never;

describe('wallet statusView from a raw node view', () => {
  it('takes chain state from the node and config and keys from the wallet, then passes the protocol check', () => {
    const view = walletStatusView(raw, 'regtest');
    expect(view.height).toBe(5);
    expect((view.config as { protocol: { network: string } }).protocol.network).toBe('regtest');
    expect(Object.keys(view.proofKeys as object).sort()).toEqual(['claimOwner', 'listing', 'stake', 'transfer']);
    expect((view.referrers as Map<string, unknown>).get('77')).toEqual({ payoutScriptHex: '0014aa' });
  });

  it('refuses a raw view for another network', () => {
    expect(() => walletStatusView({ ...(raw as object), network: 'signet' } as never, 'regtest')).toThrow('signet');
  });
});
