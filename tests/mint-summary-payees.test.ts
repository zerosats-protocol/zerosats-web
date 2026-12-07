import { describe, expect, it } from 'vitest';
import { bitcoinAddressToScriptHex, protocolDestinations } from 'zerosats-validator/consensus/browser';
import type { TransactionSummary } from '../src/api/types';
import { createMintTransactionOutputs } from '../src/api/transaction-output-builders';
import { getMintPricing } from '../src/mint/pricing';
import { ACTIVE_NETWORK } from '../src/node/network';
import { requireConfirmedMintTerms } from '../src/wallet/mint-confirmed-terms';

// M1 (Fable review round 3, 2026-11-25): the MINT confirmation showed the no-referrer payout address as the payee
// while consensus (config.mint.treasury_script) and buildMint pay the treasury, so every MINT was refused by the
// confirmed-terms check. The summary is built here as MintPage builds it and compared with the consensus scripts.
function mintSummary(): TransactionSummary {
  const pricing = getMintPricing(0, 1);
  return {
    kind: 'mint', mintShares: 1, networkFeeSats: 500n, burnSats: 0n,
    outputs: createMintTransactionOutputs({
      treasuryAddress: pricing.treasuryAddress, voucherWalletAddress: pricing.voucherWalletAddress,
      notConfiguredLabel: 'not configured', mintCostSats: pricing.mintCostSats, voucherFeeSats: 25_000n,
      mintPurpose: 'mint', voucherPurpose: 'vouchers',
    }),
  };
}

describe('the payees a MINT confirmation shows', () => {
  it('are the treasury and voucher scripts consensus requires', () => {
    const [treasury, voucher] = mintSummary().outputs;
    const destinations = protocolDestinations(ACTIVE_NETWORK);
    expect(bitcoinAddressToScriptHex(treasury.destination, ACTIVE_NETWORK)).toBe(destinations.treasuryScriptHex);
    expect(bitcoinAddressToScriptHex(voucher.destination, ACTIVE_NETWORK)).toBe(destinations.voucherPayoutScriptHex);
  });

  it('pass the confirmed-terms check against a draft paying those scripts, P2A marker and change included', () => {
    const summary = mintSummary();
    const destinations = protocolDestinations(ACTIVE_NETWORK);
    const draft = {
      paymentChoices: { selectedTreasurySats: String(summary.outputs[0].amount) },
      outputs: [{ sats: 240, scriptHex: '51024e73' },
        { sats: Number(summary.outputs[0].amount), scriptHex: destinations.treasuryScriptHex },
        { sats: Number(summary.outputs[1].amount), scriptHex: destinations.voucherPayoutScriptHex },
        { sats: 50_000, scriptHex: '5120' + '99'.repeat(32) }],
    };
    expect(() => requireConfirmedMintTerms(summary, draft)).not.toThrow();
  });
});
