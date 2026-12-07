import { describe, expect, it } from 'vitest';
import { estimateTxFeeSats } from 'zerosats-validator/consensus/browser';
import { parseTransferAmount, revealChangeOutput } from '../src/wallet/proof-reveal-change';

const config = { market: { carrier_commit_sats: 50_000 }, transfer: { anchor_sats: 1_000 } };
const funding = { amountSats: '20000', scriptHex: `0014${'aa'.repeat(20)}` };

describe('regtest TRANSFER reveal change', () => {
  it('returns funding plus carrier minus marker and the validator reveal fee to the funding script', () => {
    const revealFeeSats = estimateTxFeeSats('TRANSFER', { inputCount: 2, outputCount: 2 }, 1).revealFeeSats;
    expect(revealChangeOutput(config, funding, 1)).toEqual({
      sats: Number(20_000n + 50_000n - 1_000n - revealFeeSats),
      scriptHex: funding.scriptHex,
    });
  });

  it('refuses a change output below dust', () => {
    expect(() => revealChangeOutput(config, { ...funding, amountSats: '0' }, 1_000)).toThrow('dust');
  });
});

describe('regtest TRANSFER amount', () => {
  it('accepts whole ZSAT up to the note value and rejects anything else', () => {
    expect(parseTransferAmount('500', 1_000n * 100_000_000n)).toBe(50_000_000_000n);
    expect(parseTransferAmount('1000', 1_000n * 100_000_000n)).toBe(100_000_000_000n);
    expect(() => parseTransferAmount('1001', 1_000n * 100_000_000n)).toThrow('exceeds');
    expect(() => parseTransferAmount('0', 1_000n)).toThrow('positive whole');
    expect(() => parseTransferAmount('1.5', 1_000n)).toThrow('positive whole');
    expect(() => parseTransferAmount(500, 1_000n)).toThrow('positive whole');
  });
});
