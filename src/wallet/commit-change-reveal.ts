import { MARKET_DUST_THRESHOLD_SATS } from 'zerosats-validator/consensus/params';
import { ACTIVE_NETWORK } from '../node/network';
import { codedError } from './node-transaction-shared';
import {
  proofMarkerSats,
  proofRevealChangeOutput,
  type MarkerAmountConfig,
  selectRevealFundingOutput,
  selectStakeRevealFundingOutput,
} from './proof-reveal-change';
import { revealPaidFromCommitChange } from './reveal-funding';
import { builderUtxo, type FundingUtxo } from './wallet-utxos';
import type { WalletBrowser } from './wallet-browser-loader';

// A wallet with one output pays a proof-carrier reveal (STAKE, UNSTAKE, self-funded TRANSFER) from its commit's
// change. The reveal spends all of it, so the proof must bind the exact change: commit change + carrier - marker -
// the reveal fee the builder will estimate (validator estimateProofCarrierRevealFee). An undercount would be burned
// as fee, and the builder refuses a reveal whose fee exceeds its own estimate (REVEAL_FEE_EXCEEDS_ESTIMATE).
export type ProofOutput = { sats: number; scriptHex: string };

// The status view's consensus config; the marker amount and script are checked before they enter a proof.
type MarkerConfig = MarkerAmountConfig & { mint?: { p2a_marker_script?: unknown; [field: string]: unknown } };

function markerOutput(
  config: MarkerConfig,
  operation: 'STAKE' | 'UNSTAKE' | 'TRANSFER',
  fallbackSats: bigint,
): ProofOutput {
  const sats = proofMarkerSats(config, operation, fallbackSats);
  const scriptHex = config.mint?.p2a_marker_script;
  if (!Number.isSafeInteger(sats) || sats <= 0 || typeof scriptHex !== 'string' || !/^[0-9a-f]{2,}$/.test(scriptHex)) {
    throw codedError('NODE_CONFIG_INCOMPLETE', 'the wallet config has no P2A marker output');
  }
  return { sats, scriptHex };
}

export async function planCommitChangeReveal(input: {
  walletBrowser: Pick<WalletBrowser, 'planProofCarrierCommit' | 'estimateProofCarrierRevealFee' | 'P2A_MARKER_SATS'>;
  operation: 'STAKE' | 'UNSTAKE' | 'TRANSFER';
  carrier: ReturnType<typeof builderUtxo>;
  config: MarkerConfig;
  // Every other BTC output of the reveal besides the marker and the change (none for STAKE, UNSTAKE and TRANSFER).
  extraOutputs?: readonly ProofOutput[];
  feeRateSatVb: number;
}): Promise<{ marker: ProofOutput; changeOutput: ProofOutput }> {
  const commit = input.walletBrowser.planProofCarrierCommit({
    carrierFundingUtxo: input.carrier,
    feeRateSatVb: input.feeRateSatVb,
    network: ACTIVE_NETWORK,
  });
  const marker = markerOutput(input.config, input.operation, input.walletBrowser.P2A_MARKER_SATS);
  const otherOutputs = [marker, ...(input.extraOutputs ?? [])];
  // The estimate needs the change output's script and a placeholder amount; the virtual size does not depend on it.
  const placeholderChange = { sats: Number(MARKET_DUST_THRESHOLD_SATS), scriptHex: commit.commitChangeScriptHex };
  const estimate = input.walletBrowser.estimateProofCarrierRevealFee({
    operation: input.operation,
    outputs: [...otherOutputs, placeholderChange],
    feeRateSatVb: input.feeRateSatVb,
    fundingScriptHex: commit.commitChangeScriptHex,
    network: ACTIVE_NETWORK,
  });
  try {
    const changeOutput = proofRevealChangeOutput({
      fundingUtxo: { amountSats: commit.commitChangeSats, scriptHex: commit.commitChangeScriptHex },
      carrierSats: BigInt(commit.carrierSats),
      // The change is what is left after every other output of the reveal, not only the marker.
      otherOutputsSats: otherOutputs.reduce((sum, output) => sum + BigInt(output.sats), 0n),
      revealFeeSats: BigInt(estimate.feeSats),
    });
    return { marker, changeOutput };
  } catch (error) {
    if ((error as { code?: string }).code !== 'PROOF_REVEAL_CHANGE_DUST') throw error;
    // The wallet's single output cannot pay the reveal: the balance is short by what keeps the change above dust.
    throw Object.assign(codedError('INSUFFICIENT_FUNDS', `${input.operation} reveal change would be dust`), {
      shortfallSats: (error as { shortfallSats: string }).shortfallSats,
    });
  }
}

// The builder options that carry the reveal's payment: a separate funding output, or the commit's change.
export type BuilderRevealFunding = {
  fundingUtxos: Array<ReturnType<typeof builderUtxo>>;
  revealFromCommitChange?: true;
};

type RevealFundingInput = {
  walletBrowser: Pick<WalletBrowser, 'planProofCarrierCommit' | 'estimateProofCarrierRevealFee' | 'P2A_MARKER_SATS'>;
  carrier: FundingUtxo;
  funding: readonly FundingUtxo[];
  config: MarkerConfig;
  feeRateSatVb: number;
};

// STAKE and UNSTAKE reveal outputs (marker and proof-bound change) and where their reveal is paid from.
export async function stakeRevealFunding(
  input: RevealFundingInput & {
    operation: 'STAKE' | 'UNSTAKE';
    config: Parameters<typeof selectStakeRevealFundingOutput>[0];
  },
): Promise<{ outputs: ProofOutput[]; builderFunding: BuilderRevealFunding }> {
  const selected = revealPaidFromCommitChange(input.funding) ? null : selectStakeRevealFundingOutput(
    input.config, input.funding as Array<{ amountSats: string; scriptHex: string } & FundingUtxo>, input.feeRateSatVb,
  );
  if (!selected) {
    // No other output, or none that can pay the reveal and leave nondust change: pay from the carrier's commit change.
    const { marker, changeOutput } = await planCommitChangeReveal({
      walletBrowser: input.walletBrowser, operation: input.operation, carrier: builderUtxo(input.carrier),
      config: input.config, feeRateSatVb: input.feeRateSatVb,
    });
    return { outputs: [marker, changeOutput], builderFunding: { fundingUtxos: [], revealFromCommitChange: true } };
  }
  return { outputs: selected.outputs, builderFunding: { fundingUtxos: [builderUtxo(selected.fundingUtxo)] } };
}

// The proof-bound change output of a self-funded TRANSFER and where its reveal is paid from.
export async function transferRevealFunding(
  input: RevealFundingInput & { transferConfig: Parameters<typeof selectRevealFundingOutput>[0] },
): Promise<{ changeOutput: ProofOutput; builderFunding: BuilderRevealFunding }> {
  const selected = revealPaidFromCommitChange(input.funding) ? null : selectRevealFundingOutput(
    input.transferConfig, input.funding as Array<{ amountSats: string; scriptHex: string } & FundingUtxo>,
    input.feeRateSatVb,
  );
  if (!selected) {
    const { changeOutput } = await planCommitChangeReveal({
      walletBrowser: input.walletBrowser, operation: 'TRANSFER', carrier: builderUtxo(input.carrier),
      config: input.config, feeRateSatVb: input.feeRateSatVb,
    });
    return { changeOutput, builderFunding: { fundingUtxos: [], revealFromCommitChange: true } };
  }
  return { changeOutput: selected.changeOutput, builderFunding: { fundingUtxos: [builderUtxo(selected.fundingUtxo)] } };
}
