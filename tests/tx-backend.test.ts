import { describe, expect, it, vi } from 'vitest';
import { NodeTxBackend } from '../src/wallet/tx-backend';
import { NodeApiError, type NodeApiClient } from '../src/api/node-client';
import { OkxAdapter, UnisatAdapter } from '../src/wallet/adapters';

const raw = (stateRoot: string, height = 5) => ({
  version: 1, network: 'regtest', height, stateRoot, mint: { mintStartHeight: 0 }, market: {}, nodes: {}, referrers: [],
  referralBindings: [],
});
const account = { address: 'bcrt1powner', xOnlyPublicKeyHex: 'cd'.repeat(32), publicKeyHex: `02${'cd'.repeat(32)}` };
const wallet = { id: 'regtest' as const, connect: async () => ({ address: account.address }) };

function node(overrides: Partial<Record<keyof NodeApiClient, unknown>>): NodeApiClient {
  return overrides as unknown as NodeApiClient;
}

describe('node transaction backend', () => {
  it('unlocks UniSat before reading funding outputs', async () => {
    const calls: string[] = [];
    const fundingWallet = new UnisatAdapter({
      getAccounts: async () => { calls.push('accounts'); return []; },
      requestAccounts: async () => { calls.push('requestAccounts'); return [account.address]; },
      getBitcoinUtxos: async () => { calls.push('utxos'); return [{ txid: 'ab'.repeat(32), vout: 0,
        satoshis: 9_000, scriptPk: `5120${'11'.repeat(32)}` }]; },
    });
    const backend = new NodeTxBackend({ network: 'regtest', wallet: fundingWallet, account, nodes: [node({})] });
    expect((await backend.fundingUtxos())[0].amountSats).toBe('9000');
    expect(calls).toEqual(['accounts', 'requestAccounts', 'utxos']);
  });

  it('reports a rejected unlock and an empty post-unlock UTXO response separately', async () => {
    const lockedWallet = new UnisatAdapter({ getAccounts: async () => [],
      requestAccounts: async () => { throw new Error('cancel'); }, getBitcoinUtxos: async () => [] });
    const locked = new NodeTxBackend({ network: 'regtest', wallet: lockedWallet, account, nodes: [node({})] });
    await expect(locked.fundingUtxos()).rejects.toMatchObject({ code: 'WALLET_LOCKED' });
    const emptyWallet = new UnisatAdapter({ getAccounts: async () => [],
      requestAccounts: async () => [account.address], getBitcoinUtxos: async () => [] });
    const empty = new NodeTxBackend({ network: 'regtest', wallet: emptyWallet, account, nodes: [node({})] });
    await expect(empty.fundingUtxos()).rejects.toMatchObject({ code: 'WALLET_UTXOS_UNAVAILABLE' });
  });

  it('rejects a changed account and leaves an unlocked empty wallet for the funding check', async () => {
    const switchedWallet = new UnisatAdapter({ getAccounts: async () => [],
      requestAccounts: async () => ['bcrt1pchanged'], getBitcoinUtxos: async () => [] });
    const switched = new NodeTxBackend({ network: 'regtest', wallet: switchedWallet, account, nodes: [node({})] });
    await expect(switched.fundingUtxos()).rejects.toMatchObject({ code: 'WALLET_ACCOUNT_CHANGED' });
    const unlockedWallet = new UnisatAdapter({ getAccounts: async () => [account.address],
      requestAccounts: async () => [account.address], getBitcoinUtxos: async () => [] });
    const unlocked = new NodeTxBackend({ network: 'regtest', wallet: unlockedWallet, account, nodes: [node({})] });
    expect(await unlocked.fundingUtxos()).toEqual([]);
  });

  it('uses OKX connect to unlock before reading its outputs when account lookup is available', async () => {
    const calls: string[] = [];
    const okxWallet = new OkxAdapter({
      getAccounts: async () => { calls.push('accounts'); return []; },
      connect: async () => { calls.push('connect'); return [{ address: account.address }]; },
      getBitcoinUtxos: async () => { calls.push('utxos'); return [{ txid: 'ab'.repeat(32), vout: 0,
        satoshis: 9_000, scriptPk: `5120${'11'.repeat(32)}` }]; },
    });
    const backend = new NodeTxBackend({ network: 'regtest', wallet: okxWallet, account, nodes: [node({})] });
    expect((await backend.fundingUtxos())[0].amountSats).toBe('9000');
    expect(calls).toEqual(['accounts', 'connect', 'utxos']);
  });

  it('builds the status view from the root two of three nodes agree on', async () => {
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [
      node({ statusViewRaw: async () => raw('7') }),
      node({ statusViewRaw: async () => raw('8') }),
      node({ statusViewRaw: async () => raw('7') }),
    ] });
    expect((await backend.statusView()).stateRoot).toBe('7');
  });

  it('refuses to build when no root has two thirds of the nodes', async () => {
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [
      node({ statusViewRaw: async () => raw('7') }),
      node({ statusViewRaw: async () => raw('8') }),
      node({ statusViewRaw: async () => raw('9') }),
    ] });
    await expect(backend.statusView()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
  });

  it('pays the three-block fee target and keeps the estimated flag', async () => {
    const targets = { 1: { feeRateSatPerVb: 9, estimated: true }, 3: { feeRateSatPerVb: 4, estimated: false },
      6: { feeRateSatPerVb: 2, estimated: true } };
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [node({ fees: async () => ({ targets }) })] });
    expect(await backend.feeRate()).toEqual({ feeRateSatPerVb: 4, estimated: false });
  });

  it('broadcasts commit before reveal through the first node and mines on regtest', async () => {
    const events: string[] = [];
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account,
      mineBlock: async () => { events.push('mine'); },
      nodes: [node({ relayTransaction: async (hex: string) => {
        events.push(hex);
        return { txid: `id-${hex}` };
      } })] });
    expect(await backend.broadcast(['aa', 'bb'])).toEqual(['id-aa', 'id-bb']);
    expect(events).toEqual(['aa', 'bb', 'mine']);
  });

  it('reports the confirmation height once the node scan shows the transaction', async () => {
    const txid = 'ef'.repeat(32);
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [node({
      status: async () => ({ height: 20 }),
      notesScan: async () => ({ height: 21, fromHeight: 19, nextHeight: null, blocks: [
        { height: 21, payloads: [{ txid, txIndex: 1, payloadHex: '00' }] },
      ] }),
    })] });
    expect(await backend.awaitConfirmation(txid, { timeoutMs: 1_000 })).toBe(21);
  });

  it('goes on at nextHeight when the node ends a page early, so the block after it is not skipped', async () => {
    // The node's byte budget ended the first page after block 20; the transaction is in block 25, below the tip - 1
    // that the watcher would otherwise jump to.
    const txid = 'ef'.repeat(32);
    const asked: number[] = [];
    const notesScan = async (fromHeight: number) => {
      asked.push(fromHeight);
      if (fromHeight === 19) {
        return { height: 30, fromHeight, nextHeight: 21,
          blocks: [{ height: 19, payloads: [] }, { height: 20, payloads: [] }] };
      }
      return { height: 30, fromHeight, nextHeight: null, blocks: [21, 22, 23, 24, 25].map((height) => ({ height,
        payloads: height === 25 ? [{ txid, txIndex: 1, payloadHex: '00' }] : [] })) };
    };
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [node({
      status: async () => ({ height: 20 }),
      notesScan,
    })] });
    expect(await backend.awaitConfirmation(txid, { timeoutMs: 1_000 })).toBe(25);
    expect(asked).toEqual([19, 21]);
  });

  it('continues confirmation polling through NODE_SYNCING', async () => {
    vi.useFakeTimers();
    const txid = 'ef'.repeat(32);
    const notesScan = vi.fn()
      .mockRejectedValueOnce(new NodeApiError('NODE_SYNCING', 'node is syncing with Bitcoin', 503))
      .mockResolvedValueOnce({ height: 22, fromHeight: 0, nextHeight: null, blocks: [
        { height: 22, payloads: [{ txid, txIndex: 1, payloadHex: '00' }] },
      ] });
    const backend = new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [node({
      status: async () => { throw new NodeApiError('NODE_SYNCING', 'node is syncing with Bitcoin', 503); },
      notesScan,
    })] });

    try {
      const waiting = backend.awaitConfirmation(txid, { timeoutMs: 5_000 });
      await vi.advanceTimersByTimeAsync(2_000);
      await expect(waiting).resolves.toBe(22);
      expect(notesScan).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
