import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import { VOUCHER_PRICE_SATS, VOUCHERS_PER_MINT, type ZsatNetwork } from 'zerosats-validator/consensus/params';
import { buildMint, setWalletNetwork } from 'zerosats-validator/wallet-browser';
import type { TransactionSummary } from '../../src/api/types';
import { createMintTransactionOutputs } from '../../src/api/transaction-output-builders';
import { getMintPricing } from '../../src/mint/pricing';
import { mintParameters, mintStartHeight } from '../../src/node/network-params';
import { requireConfirmedMintTerms } from '../../src/wallet/mint-confirmed-terms';

// Round 4 of the Fable review (2026-11-25): the MINT payee check against the validator's real buildMint, not a draft
// written by hand, with the network's own configuration (the validator's config.json / config.signet.json, as the
// build's network-params plugin reads them). The caller sets ACTIVE_NETWORK to `network`.
const CONFIG_FILES: Record<string, string> = { regtest: 'config.json', signet: 'config.signet.json' };
type Draft = { outputs: Array<{ sats: number; scriptHex: string }>; paymentChoices: { selectedTreasurySats: string } };

function pageSummary(soldShares: number, units: number): TransactionSummary {
  const pricing = getMintPricing(soldShares, units);
  return { kind: 'mint', mintShares: units, networkFeeSats: 500n, burnSats: 0n,
    outputs: createMintTransactionOutputs({ treasuryAddress: pricing.treasuryAddress,
      voucherWalletAddress: pricing.voucherWalletAddress, notConfiguredLabel: 'Not configured',
      mintCostSats: pricing.mintCostSats, voucherFeeSats: VOUCHER_PRICE_SATS * BigInt(VOUCHERS_PER_MINT),
      mintPurpose: 'mint', voucherPurpose: 'vouchers' }) };
}

let mintKeyIndex = 100;
async function realDraft(network: ZsatNetwork, soldShares: number, units: number): Promise<Draft> {
  const config = JSON.parse(readFileSync(`node_modules/zerosats-validator/${CONFIG_FILES[network]}`, 'utf8'));
  const start = mintStartHeight() ?? 0;
  const walletScript = '5120' + '11'.repeat(32);
  setWalletNetwork(network);
  return await buildMint({
    requestedShares: units,
    fundingUtxos: [{ txid: 'a1'.repeat(32), index: 0, scriptHex: walletScript, amountSats: '900000000' }],
    carrierFundingUtxo: { txid: 'a2'.repeat(32), index: 0, scriptHex: walletScript, amountSats: '100000',
      confirmedHeight: 0 },
    carrierSigningPubKeyHex: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
    feeRateSatVb: 1, walletSeedHex: '00112233445566778899aabbccddeeff', mintKeyIndex: mintKeyIndex++,
    statusView: { ruleVersion: 2, upgrade: { status: 'CURRENT', quietPeriod: false }, height: start + 10, config,
      mint: { mintedShares: soldShares, mintStartHeight: start, closeHeight: null } },
  } as never) as Draft;
}

const outcome = (run: () => void) => {
  try {
    run();
  } catch (error) {
    return (error as { code?: string }).code ?? 'threw';
  }
  return 'accepted';
};

export async function checkRealMintDrafts(network: ZsatNetwork): Promise<void> {
  const { stageShares, totalShares } = mintParameters(network);
  // Within a stage, across a stage boundary, and the last share.
  for (const [sold, units] of [[0, 1], [0, 2], [stageShares - 1, 2], [stageShares, 1], [totalShares - 1, 1]]) {
    const draft = await realDraft(network, sold, units);
    expect(outcome(() => requireConfirmedMintTerms(pageSummary(sold, units), draft)), `${sold} sold, ${units}`)
      .toBe('accepted');
  }
  // The same real draft with its treasury or voucher payment sent elsewhere is refused.
  const draft = await realDraft(network, 0, 1);
  const destinations = protocolDestinations(network);
  const elsewhere = '5120' + 'aa'.repeat(32);
  for (const script of [destinations.treasuryScriptHex, destinations.voucherPayoutScriptHex]) {
    const moved = { ...draft, outputs: draft.outputs.map((row) => (row.scriptHex === script
      ? { ...row, scriptHex: elsewhere } : row)) };
    expect(outcome(() => requireConfirmedMintTerms(pageSummary(0, 1), moved))).toBe('MINT_TERMS_CHANGED');
  }
}
