import { describe, expect, it, vi } from 'vitest';
import type { TransactionState } from '../src/api/types';

// sendAndFollow tells its caller when the transactions may be on the network, so the notes they spend can be held
// back before anything else can fail (review round 1, A3).
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ finalize: (psbts: string[]) => psbts.map(() => 'aa') }),
}));
vi.mock('../src/wallet/node-tx-backend', () => ({ nodeTxBackend: async () => ({}) }));
vi.mock('../src/api/node-wallet-balance', () => ({ forgetNodeWalletScan: () => undefined }));
vi.mock('../src/node/network', () => ({ ACTIVE_NETWORK: 'regtest' }));
vi.mock('../src/node/network-params', () => ({ mintStartHeight: () => 0 }));

const { sendAndFollow } = await import('../src/wallet/node-transaction-shared');
type Backend = Parameters<typeof sendAndFollow>[0];
const txid = 'cd'.repeat(32);

function backendThat(broadcast: () => Promise<string[]>): Backend {
  return { broadcast, awaitConfirmation: async () => 12 } as unknown as Backend;
}

async function run(backend: Backend, afterBroadcast?: () => Promise<void>) {
  const events: string[] = [];
  const states: string[] = [];
  let error: unknown;
  try {
    const follow = sendAndFollow(backend, ['psbt'], afterBroadcast, undefined, undefined,
      () => events.push('possibly broadcast'));
    for await (const state of follow as AsyncGenerator<TransactionState>) states.push(state.status);
  } catch (caught) {
    error = caught;
  }
  return { events, states, error };
}

describe('sendAndFollow broadcast notification', () => {
  it('notifies once when the node accepted the transactions', async () => {
    const { events, states, error } = await run(backendThat(async () => [txid]));
    expect(error).toBeUndefined();
    expect(events).toEqual(['possibly broadcast']);
    expect(states).toEqual(['signed', 'mempool', 'confirmed']);
  });

  it('notifies before the after-broadcast step, so its failure cannot skip the notification', async () => {
    const { events, states, error } = await run(backendThat(async () => [txid]), async () => {
      throw new Error('storage quota exceeded');
    });
    expect((error as Error).message).toBe('storage quota exceeded');
    expect(events).toEqual(['possibly broadcast']);
    expect(states).toEqual([]);
  });

  it('notifies when the broadcast fails without an answer from the node', async () => {
    const { events, error } = await run(backendThat(async () => {
      throw Object.assign(new Error('node request timed out'), { code: 'TIMEOUT' });
    }));
    expect((error as { code: string }).code).toBe('TIMEOUT');
    expect(events).toEqual(['possibly broadcast']);
  });

  it('does not notify when the node refused the transaction with a 4xx answer', async () => {
    for (const status of [400, 422, 499]) {
      const { events, error } = await run(backendThat(async () => {
        throw Object.assign(new Error('refused'), { code: 'RELAY_REJECTED', status });
      }));
      expect((error as { status: number }).status).toBe(status);
      expect(events).toEqual([]);
    }
  });

  it('notifies on a 5xx answer: bitcoind may have accepted the transaction before the node failed', async () => {
    for (const status of [500, 502, 504]) {
      const { events, error } = await run(backendThat(async () => {
        throw Object.assign(new Error('the node relay is unavailable'), { code: 'RELAY_UNAVAILABLE', status });
      }));
      expect((error as { status: number }).status).toBe(status);
      expect(events).toEqual(['possibly broadcast']);
    }
  });
});
