import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeTxBackend } from '../src/wallet/tx-backend';
import { NodeApiError, type NodeApiClient } from '../src/api/node-client';
import { getWalletErrorMessageValues } from '../src/wallet/error-message-key';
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

  // The same Bitcoin account may hold listing anchors (330 sats) on the signet network.
  it('never funds a rehearsal transaction with a 330-sat output', async () => {
    const script = `5120${'11'.repeat(32)}`;
    const sizes = [330, 331, 329, 9_000, 330];
    const fundingWallet = new UnisatAdapter({
      getAccounts: async () => [account.address], requestAccounts: async () => [account.address],
      getBitcoinUtxos: async () => sizes.map((satoshis, vout) => ({ txid: 'ab'.repeat(32), vout, satoshis,
        scriptPk: script })),
    });
    const funding = async (network: 'rehearsal' | 'signet' | 'mainnet') => (await new NodeTxBackend({
      network, wallet: fundingWallet, account, nodes: [node({})] }).fundingUtxos()).map((utxo) => utxo.amountSats);
    expect(await funding('rehearsal')).toEqual(['331', '329', '9000']);
    expect(await funding('signet')).toEqual(sizes.map(String));
    expect(await funding('mainnet')).toEqual(sizes.map(String));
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
    expect(await backend.feeRate(undefined)).toEqual({ feeRateSatPerVb: 4, estimated: false });
  });

  const feeNode = (feeRateSatPerVb: number, estimated = true) => node({ fees: async () => {
    const rate = { feeRateSatPerVb, estimated };
    return { targets: { 1: rate, 3: rate, 6: rate } };
  } });
  const silentNode = node({ fees: async () => { throw new NodeApiError('OFFLINE', 'no answer'); } });
  const feeBackend = (...nodes: NodeApiClient[]) => new NodeTxBackend({ network: 'regtest', wallet, account, nodes });

  it('pays the highest of close fee rates and refuses rates far apart', async () => {
    expect((await feeBackend(feeNode(2), feeNode(3)).feeRate(undefined)).feeRateSatPerVb).toBe(3);
    expect((await feeBackend(feeNode(50), feeNode(100)).feeRate(undefined)).feeRateSatPerVb).toBe(100);
    // Over twice, but only 5 sat/vB apart.
    expect((await feeBackend(feeNode(2), feeNode(7)).feeRate(undefined)).feeRateSatPerVb).toBe(7);
    for (const order of [[feeNode(2), feeNode(1_000)], [feeNode(1_000), feeNode(2)]]) {
      await expect(feeBackend(...order).feeRate(undefined)).rejects.toMatchObject({ code: 'FEE_RATES_DISAGREE' });
      expect(getWalletErrorMessageValues('FEE_RATES_DISAGREE')).toEqual({ low: '2', high: '1000' });
    }
  });

  it('uses the one node that answers, and fails when none does', async () => {
    expect((await feeBackend(silentNode, feeNode(40)).feeRate(undefined)).feeRateSatPerVb).toBe(40);
    expect((await feeBackend(feeNode(40)).feeRate(undefined)).feeRateSatPerVb).toBe(40);
    await expect(feeBackend(silentNode, silentNode).feeRate(undefined)).rejects.toMatchObject({ code: 'OFFLINE' });
  });

  it('leaves out a node without an estimate while another has one', async () => {
    expect((await feeBackend(feeNode(1, false), feeNode(40)).feeRate(undefined)).feeRateSatPerVb).toBe(40);
    expect((await feeBackend(feeNode(1, false), feeNode(1, false)).feeRate(undefined)).feeRateSatPerVb).toBe(1);
  });

  it('refuses a rate that rose too much since the confirmation, also with one node', async () => {
    await expect(feeBackend(feeNode(10)).feeRate(2)).rejects.toMatchObject({ code: 'NETWORK_FEE_CHANGED' });
    expect(getWalletErrorMessageValues('NETWORK_FEE_CHANGED')).toEqual({ shown: '2', now: '10' });
    expect((await feeBackend(feeNode(4)).feeRate(2)).feeRateSatPerVb).toBe(4);
    expect((await feeBackend(feeNode(15)).feeRate(10)).feeRateSatPerVb).toBe(15);
    expect((await feeBackend(feeNode(2)).feeRate(10)).feeRateSatPerVb).toBe(2);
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
      status: vi.fn().mockRejectedValueOnce(new NodeApiError('NODE_SYNCING', 'node is syncing with Bitcoin', 503))
        .mockResolvedValue({ height: 20 }),
      notesScan,
    })] });

    try {
      const waiting = backend.awaitConfirmation(txid, { timeoutMs: 10_000 });
      await vi.advanceTimersByTimeAsync(6_000);
      await expect(waiting).resolves.toBe(22);
      expect(notesScan).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('the confirmation wait while the node cannot be reached', () => {
    const txid = 'ef'.repeat(32);
    const empty = { height: 20, nextHeight: null, blocks: [] };
    const page = (height: number) => ({ height, nextHeight: null,
      blocks: [{ height, payloads: [{ txid, txIndex: 1, payloadHex: '00' }] }] });
    const waitOn = (overrides: Parameters<typeof node>[0], timeoutMs = 60 * 60_000) =>
      new NodeTxBackend({ network: 'regtest', wallet, account, nodes: [node({ status: async () => ({ height: 20 }),
        ...overrides })] }).awaitConfirmation(txid, { timeoutMs, pollMs: 15_000 });
    const passing = [new NodeApiError('OFFLINE', 'node is offline'), new NodeApiError('TIMEOUT', 'timed out'),
      new NodeApiError('INVALID_RESPONSE', 'a proxy page', 502), new NodeApiError('RATE_LIMITED', 'slow down', 429)];

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it.each(passing)('asks again after $code $status and finds the confirmation, skipping no block', async (error) => {
      const notesScan = vi.fn().mockResolvedValueOnce(empty).mockRejectedValueOnce(error).mockRejectedValueOnce(error)
        .mockResolvedValue(page(23));
      const waiting = waitOn({ notesScan });
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(await waiting).toBe(23);
      // The tip read before the outage was 20: the read after it starts from there, not from the new tip.
      expect(notesScan.mock.calls.map(([fromHeight]) => fromHeight)).toEqual([19, 19, 19, 19]);
    });

    it('waits longer after each failure, at most a minute, and as usual again after an answer', async () => {
      const asked: number[] = [];
      const started = Date.now();
      const offline = passing[0];
      const answers = [offline, offline, offline, offline, offline, empty, empty, page(21)];
      const waiting = waitOn({ notesScan: async () => {
        asked.push((Date.now() - started) / 1_000);
        const answer = answers[asked.length - 1];
        if (answer instanceof Error) throw answer;
        return answer;
      } });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(await waiting).toBe(21);
      expect(asked).toEqual([0, 15, 45, 105, 165, 225, 240, 255]);
    });

    it('looks a day back when the node first answers late: the transaction may have confirmed meanwhile', async () => {
      const notesScan = vi.fn().mockResolvedValue(page(905));
      const status = vi.fn().mockRejectedValueOnce(passing[0]).mockRejectedValueOnce(passing[0])
        .mockResolvedValue({ height: 910 });
      const waiting = waitOn({ status, notesScan });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await waiting).toBe(905);
      expect(notesScan.mock.calls[0][0]).toBe(910 - 144);
    });

    it('ends with NOT_CONFIRMED at the time limit, not after it, when the node stays away', async () => {
      const started = Date.now();
      let endedAfter = 0;
      const waiting = waitOn({ notesScan: async () => { throw passing[0]; } }, 100_000)
        .catch((error: unknown) => { endedAfter = Date.now() - started; throw error; });
      const outcome = expect(waiting).rejects.toMatchObject({ code: 'NOT_CONFIRMED' });
      await vi.advanceTimersByTimeAsync(200_000);
      await outcome;
      expect(endedAfter).toBe(100_000);
    });

    it.each([new NodeApiError('INVALID_RESPONSE', 'bad scan answer', 200), new NodeApiError('NOT_FOUND', 'gone', 404),
      new TypeError('a bug')])('ends at once for an answer that waiting cannot change (%s)', async (error) => {
      const notesScan = vi.fn().mockRejectedValue(error);
      await expect(waitOn({ notesScan })).rejects.toBe(error);
      expect(notesScan).toHaveBeenCalledTimes(1);
    });
  });
});
