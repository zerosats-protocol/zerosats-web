import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ remember: vi.fn(), deliver: vi.fn() }));
vi.mock('../src/wallet/anchor-presigns', () => ({ rememberPresigns: mocks.remember }));
vi.mock('../src/wallet/anchor-presign-delivery', () => ({ startPresignDelivery: mocks.deliver }));

import { startListPresignsAfterBroadcast } from '../src/wallet/list-presign-broadcast';

describe('LIST presign delivery', () => {
  it('starts delivery after remembering presigns and before confirmation', async () => {
    const calls: string[] = [];
    mocks.remember.mockImplementation(async () => { calls.push('remember'); });
    mocks.deliver.mockImplementation(() => { calls.push('deliver'); });
    await startListPresignsAfterBroadcast({
      network: 'regtest', identity: { ownerPk: 'owner' }, revealTxid: 'ab'.repeat(32),
      presigns: [{ lotIndex: 0, psbt: 'psbt' }], nodeUrls: ['http://node.example'], configuredCount: 1,
    });
    expect(calls).toEqual(['remember', 'deliver']);
    expect(mocks.deliver).toHaveBeenCalledWith({
      network: 'regtest', identity: { ownerPk: 'owner' }, nodeUrls: ['http://node.example'], configuredCount: 1,
    });
    expect(calls.includes('confirmed')).toBe(false);
  });
});
