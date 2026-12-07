// Proof-carrier reveals (TRANSFER, LIST, STAKE) have proof-bound outputs and no free change, so they are funded from a
// small output made for that purpose; any change must be one of the proof's own outputs, fixed before proving.
import { ATOMIC_PER_ZSAT, MARKET_DUST_THRESHOLD_SATS } from 'zerosats-validator/consensus/params';
import { estimateTxFeeSats } from 'zerosats-validator/consensus/browser';

// TRANSFER reveal inputs: the small funding output and the carrier; outputs: the marker and the proof-bound change.
const TRANSFER_REVEAL_SHAPE = { inputCount: 2, outputCount: 2 };

// The validator has no STAKE fee estimate yet; a STAKE reveal is about a TRANSFER reveal in size, so STAKE budgets
// twice that and buildStake still refuses a reveal whose fee is below the rate.
const STAKE_REVEAL_FEE_MULTIPLIER = 2n;

type RevealConfig = {
  market: { carrier_commit_sats?: number };
  transfer: { anchor_sats: number };
  mint: { p2a_marker_sats: number; p2a_marker_script: string };
};

type RevealFundingUtxo = { amountSats: string; scriptHex: string };

// The status view config fields the marker amount can come from.
export type MarkerAmountConfig = {
  market?: { p2a_marker_sats?: unknown; [field: string]: unknown };
  transfer?: { anchor_sats?: unknown; [field: string]: unknown };
  mint?: { p2a_marker_sats?: unknown; [field: string]: unknown };
};

// The P2A marker amount in the order the validator's builders read it (wallet-api proof-transactions.mjs): STAKE and
// UNSTAKE take market.p2a_marker_sats, then mint.p2a_marker_sats; TRANSFER takes transfer.anchor_sats first. The
// fallback is the validator's consensus constant, its last resort as well. The validator exports no getter for this.
export function proofMarkerSats(
  config: MarkerAmountConfig,
  operation: 'STAKE' | 'UNSTAKE' | 'TRANSFER',
  fallbackSats: bigint,
): number {
  const candidates = [
    ...(operation === 'TRANSFER' ? [config.transfer?.anchor_sats] : []),
    config.market?.p2a_marker_sats,
    config.mint?.p2a_marker_sats,
  ];
  return Number(candidates.find((value) => value !== undefined && value !== null) ?? fallbackSats);
}

// The reveal pays the marker and returns funding plus carrier minus the reveal fee to the funding script.
export function proofRevealChangeOutput(options: {
  fundingUtxo: { amountSats: string; scriptHex: string };
  carrierSats: bigint;
  // Every other BTC output of the reveal (the P2A marker, plus any fixed output).
  otherOutputsSats: bigint;
  revealFeeSats: bigint;
}): { sats: number; scriptHex: string } {
  const changeSats = BigInt(options.fundingUtxo.amountSats) + options.carrierSats - options.otherOutputsSats
    - options.revealFeeSats;
  if (changeSats < MARKET_DUST_THRESHOLD_SATS) {
    // shortfallSats: what the funding output lacks to leave a change above dust.
    throw Object.assign(new RangeError('proof reveal change would be dust'), {
      code: 'PROOF_REVEAL_CHANGE_DUST',
      shortfallSats: (MARKET_DUST_THRESHOLD_SATS - changeSats).toString(),
    });
  }
  return { sats: Number(changeSats), scriptHex: options.fundingUtxo.scriptHex };
}

export function revealChangeOutput(
  config: Pick<RevealConfig, 'market' | 'transfer'>,
  fundingUtxo: { amountSats: string; scriptHex: string },
  feeRateSatVb: number,
) {
  return proofRevealChangeOutput({
    fundingUtxo,
    carrierSats: BigInt(config.market.carrier_commit_sats ?? 50_000),
    otherOutputsSats: BigInt(config.transfer.anchor_sats),
    revealFeeSats: estimateTxFeeSats('TRANSFER', TRANSFER_REVEAL_SHAPE, feeRateSatVb).revealFeeSats,
  });
}

export function selectRevealFundingOutput<T extends RevealFundingUtxo>(
  config: Pick<RevealConfig, 'market' | 'transfer'>,
  fundingUtxos: readonly T[],
  feeRateSatVb: number,
): { fundingUtxo: T; changeOutput: { sats: number; scriptHex: string } } | null {
  for (const fundingUtxo of fundingUtxos) {
    try {
      return {
        fundingUtxo,
        changeOutput: revealChangeOutput(config, fundingUtxo, feeRateSatVb),
      };
    } catch (error) {
      if (!isDustChangeError(error)) throw error;
    }
  }
  return null;
}

function isDustChangeError(error: unknown): error is Error & { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error
    && error.code === 'PROOF_REVEAL_CHANGE_DUST';
}

// STAKE reveal outputs, fixed before proving: the P2A marker and the proof-bound change.
export function stakeRevealOutputs(
  config: RevealConfig,
  fundingUtxo: { amountSats: string; scriptHex: string },
  feeRateSatVb: number,
) {
  const markerSats = BigInt(proofMarkerSats(config, 'STAKE', BigInt(config.mint.p2a_marker_sats)));
  return [
    { sats: Number(markerSats), scriptHex: config.mint.p2a_marker_script },
    proofRevealChangeOutput({
      fundingUtxo,
      carrierSats: BigInt(config.market.carrier_commit_sats ?? 50_000),
      otherOutputsSats: markerSats,
      revealFeeSats: estimateTxFeeSats('TRANSFER', TRANSFER_REVEAL_SHAPE, feeRateSatVb).revealFeeSats
        * STAKE_REVEAL_FEE_MULTIPLIER,
    }),
  ];
}

export function selectStakeRevealFundingOutput<T extends RevealFundingUtxo>(
  config: RevealConfig,
  fundingUtxos: readonly T[],
  feeRateSatVb: number,
): { fundingUtxo: T; outputs: ReturnType<typeof stakeRevealOutputs> } | null {
  for (const fundingUtxo of fundingUtxos) {
    try {
      return { fundingUtxo, outputs: stakeRevealOutputs(config, fundingUtxo, feeRateSatVb) };
    } catch (error) {
      if (!isDustChangeError(error)) throw error;
    }
  }
  return null;
}

export function parseTransferAmount(amountZsat: unknown, availableAtomic: bigint): bigint {
  if (typeof amountZsat !== 'string' || !/^[1-9][0-9]{0,15}$/.test(amountZsat)) {
    throw new RangeError('transfer amount must be a positive whole ZSAT amount');
  }
  const valueAtomic = BigInt(amountZsat) * ATOMIC_PER_ZSAT;
  if (valueAtomic > availableAtomic) throw new RangeError('transfer amount exceeds the claimed note');
  return valueAtomic;
}
