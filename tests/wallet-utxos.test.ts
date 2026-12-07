import { describe, expect, it } from 'vitest';
import { toFundingUtxos, xOnlyPublicKey } from '../src/wallet/wallet-utxos';
import { UnisatAdapter } from '../src/wallet/adapters';

const TXID = 'ab'.repeat(32);
// A Taproot output: v1 funds only from the connected Taproot account.
const SCRIPT = `5120${'11'.repeat(32)}`;
const OWNER = `tb1p${'q'.repeat(58)}`;

describe('wallet extension funding', () => {
  it('turns extension outputs into builder funding UTXOs and drops malformed rows', () => {
    expect(toFundingUtxos([
      { txid: TXID.toUpperCase(), vout: 1, satoshis: 25_000, scriptPk: SCRIPT },
      { txid: 'xyz', vout: 0, satoshis: 1, scriptPk: SCRIPT },
      { txid: TXID, vout: -1, satoshis: 1, scriptPk: SCRIPT },
      { txid: TXID, vout: 2, satoshis: 0, scriptPk: SCRIPT },
    ], OWNER)).toEqual([{
      txid: TXID,
      index: 1,
      scriptHex: SCRIPT,
      amountSats: '25000',
      witnessUtxo: { scriptHex: SCRIPT, amountSats: '25000' },
      address: OWNER,
    }]);
  });

  it('uses the untweaked x-only key for carrier signing', () => {
    expect(xOnlyPublicKey(`02${'cd'.repeat(32)}`)).toBe('cd'.repeat(32));
    expect(xOnlyPublicKey('EF'.repeat(32))).toBe('ef'.repeat(32));
    expect(() => xOnlyPublicKey(`04${'cd'.repeat(64)}`)).toThrow('x-only');
  });

  it('reads UTXOs and the key through UniSat', async () => {
    const adapter = new UnisatAdapter({
      requestAccounts: async () => [OWNER],
      getPublicKey: async () => `03${'cd'.repeat(32)}`,
      getBitcoinUtxos: async () => [{ txid: TXID, vout: 0, satoshis: 9_000, scriptPk: SCRIPT }],
    });
    expect((await adapter.listUtxos(OWNER)).map((utxo) => utxo.amountSats)).toEqual(['9000']);
    expect(await adapter.xOnlyPublicKey()).toBe('cd'.repeat(32));
  });

  it('says so when a wallet cannot list its outputs', async () => {
    const adapter = new UnisatAdapter({ requestAccounts: async () => [OWNER] });
    await expect(adapter.listUtxos(OWNER)).rejects.toThrow('cannot list');
  });

  it('reads the provider-reported BTC balance without inferring it from a limited UTXO page', async () => {
    const adapter = new UnisatAdapter({
      requestAccounts: async () => [OWNER],
      getBalance: async () => ({ confirmed: 20_000, unconfirmed: 500, total: 20_500 }),
    });
    expect(await adapter.getBalance()).toEqual({
      confirmedSats: 20_000n,
      unconfirmedSats: 500n,
      totalSats: 20_500n,
    });
  });

  it('reports when the extension switches away from the connected Bitcoin account', () => {
    let accountListener: ((accounts: string[]) => void) | undefined;
    const adapter = new UnisatAdapter({
      requestAccounts: async () => [OWNER],
      on: (_event, listener) => { accountListener = listener; },
    });
    const changed: string[] = [];
    adapter.watchAccountChanges((address) => changed.push(address ?? 'disconnected'));

    accountListener?.(['bc1p-other']);
    accountListener?.([]);
    expect(changed).toEqual(['bc1p-other', 'disconnected']);
  });
});
