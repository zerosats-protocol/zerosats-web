import { describe, expect, it } from 'vitest';
import { isTaprootAddress, isTaprootScriptHex } from '../src/wallet/taproot-address';
import { toFundingUtxos } from '../src/wallet/wallet-utxos';

// BIP-350 test vector: the mainnet Taproot address of output key 79be667e…f81798 (the secp256k1 generator).
const MAINNET_TAPROOT = 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';
const KEY_DATA = MAINNET_TAPROOT.slice('bc1p'.length);

describe('Taproot-only connect', () => {
  it('accepts a Taproot address of the active network only', () => {
    expect(isTaprootAddress(MAINNET_TAPROOT, 'mainnet')).toBe(true);
    expect(isTaprootAddress(MAINNET_TAPROOT.toUpperCase(), 'mainnet')).toBe(true);
    expect(isTaprootAddress(`tb1p${KEY_DATA}`, 'signet')).toBe(true);
    expect(isTaprootAddress(`bcrt1p${KEY_DATA}`, 'regtest')).toBe(true);
    expect(isTaprootAddress(MAINNET_TAPROOT, 'signet')).toBe(false);
    expect(isTaprootAddress(`tb1p${KEY_DATA}`, 'mainnet')).toBe(false);
  });

  it('refuses native segwit, nested segwit and legacy addresses', () => {
    expect(isTaprootAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'mainnet')).toBe(false);
    expect(isTaprootAddress('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', 'signet')).toBe(false);
    expect(isTaprootAddress('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 'mainnet')).toBe(false);
    expect(isTaprootAddress('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2', 'mainnet')).toBe(false);
    // A Taproot prefix with a short (20-byte) program is not a Taproot output.
    expect(isTaprootAddress('bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kt5nd6y', 'mainnet')).toBe(false);
  });

  it('funds only from Taproot outputs of the account', () => {
    const taprootScript = `5120${'ab'.repeat(32)}`;
    const rows = [
      { txid: '11'.repeat(32), vout: 0, satoshis: 5_000, scriptPk: taprootScript },
      { txid: '22'.repeat(32), vout: 1, satoshis: 7_000, scriptPk: `0014${'cd'.repeat(20)}` },
      { txid: '33'.repeat(32), vout: 2, satoshis: 9_000, scriptPk: `a914${'ef'.repeat(20)}87` },
    ];
    expect(toFundingUtxos(rows, MAINNET_TAPROOT)).toEqual([{
      txid: '11'.repeat(32),
      index: 0,
      scriptHex: taprootScript,
      amountSats: '5000',
      witnessUtxo: { scriptHex: taprootScript, amountSats: '5000' },
      address: MAINNET_TAPROOT,
    }]);
    expect(isTaprootScriptHex(`0014${'cd'.repeat(20)}`)).toBe(false);
  });
});
