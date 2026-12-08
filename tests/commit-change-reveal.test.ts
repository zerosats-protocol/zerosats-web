import { beforeAll, describe, expect, it } from 'vitest';
import { ACTIVE_NETWORK } from '../src/node/network';
import { planCommitChangeReveal, stakeRevealFunding, transferRevealFunding } from '../src/wallet/commit-change-reveal';
import { builderUtxo, type FundingUtxo } from '../src/wallet/wallet-utxos';
import { loadWalletBrowser, type WalletBrowser } from '../src/wallet/wallet-browser-loader';

const taprootScript = `5120${'ab'.repeat(32)}`;
const markerScript = '51024e73';
const config = { mint: { p2a_marker_sats: 240, p2a_marker_script: markerScript } };
const feeRateSatVb = 3;

function wallet(txid: string, amountSats: string): FundingUtxo {
  return {
    txid, index: 0, scriptHex: taprootScript, amountSats, address: 'bc1-test',
    witnessUtxo: { scriptHex: taprootScript, amountSats },
  };
}

let walletBrowser: WalletBrowser;
beforeAll(async () => {
  walletBrowser = await loadWalletBrowser();
  walletBrowser.setWalletNetwork(ACTIVE_NETWORK);
});

describe('proof-bound change of a reveal paid from the commit change', () => {
  it.each(['STAKE', 'UNSTAKE', 'TRANSFER'] as const)('binds exactly the change the validator estimate leaves (%s)',
    async (operation) => {
      const carrier = builderUtxo(wallet('11'.repeat(32), '1000000'));
      const { marker, changeOutput } = await planCommitChangeReveal({
        walletBrowser, operation, carrier, config, feeRateSatVb,
      });
      const commit = walletBrowser.planProofCarrierCommit({ carrierFundingUtxo: carrier, feeRateSatVb,
        network: ACTIVE_NETWORK });
      const estimate = walletBrowser.estimateProofCarrierRevealFee({
        operation, outputs: [marker, { sats: 546, scriptHex: commit.commitChangeScriptHex }], feeRateSatVb,
        fundingScriptHex: commit.commitChangeScriptHex, network: ACTIVE_NETWORK,
      });
      expect(marker).toEqual({ sats: 240, scriptHex: markerScript });
      expect(BigInt(changeOutput.sats)).toBe(
        BigInt(commit.commitChangeSats) + BigInt(commit.carrierSats) - 240n - BigInt(estimate.feeSats));
      expect(changeOutput.scriptHex).toBe(commit.commitChangeScriptHex);
    });

  it('subtracts every other output of the reveal, not only the marker', async () => {
    const carrier = builderUtxo(wallet('66'.repeat(32), '1000000'));
    const fixedOutput = { sats: 1_000, scriptHex: taprootScript };
    const plain = await planCommitChangeReveal({
      walletBrowser, operation: 'TRANSFER', carrier, config, feeRateSatVb,
    });
    const withExtra = await planCommitChangeReveal({
      walletBrowser, operation: 'TRANSFER', carrier, config, extraOutputs: [fixedOutput], feeRateSatVb,
    });
    const commit = walletBrowser.planProofCarrierCommit({ carrierFundingUtxo: carrier, feeRateSatVb,
      network: ACTIVE_NETWORK });
    const estimate = walletBrowser.estimateProofCarrierRevealFee({
      operation: 'TRANSFER', outputs: [plain.marker, fixedOutput, { sats: 546, scriptHex: commit.commitChangeScriptHex }],
      feeRateSatVb, fundingScriptHex: commit.commitChangeScriptHex, network: ACTIVE_NETWORK,
    });
    expect(BigInt(withExtra.changeOutput.sats)).toBe(
      BigInt(commit.commitChangeSats) + BigInt(commit.carrierSats) - 240n - 1_000n - BigInt(estimate.feeSats));
    // The extra output also makes the reveal larger, so the change shrinks by more than the output's own amount.
    expect(plain.changeOutput.sats - withExtra.changeOutput.sats).toBeGreaterThan(1_000);
  });

  it('takes the marker amount in the validator\'s order for each operation', async () => {
    const carrier = builderUtxo(wallet('77'.repeat(32), '1000000'));
    const priced = {
      transfer: { anchor_sats: 300 },
      market: { p2a_marker_sats: 250 },
      mint: { p2a_marker_sats: 240, p2a_marker_script: markerScript },
    };
    const marker = async (operation: 'STAKE' | 'UNSTAKE' | 'TRANSFER', config: object) => (
      await planCommitChangeReveal({ walletBrowser, operation, carrier, config: config as typeof priced, feeRateSatVb })
    ).marker.sats;
    // STAKE and UNSTAKE: market first, then mint. TRANSFER: transfer first, then market, then mint.
    expect(await marker('STAKE', priced)).toBe(250);
    expect(await marker('UNSTAKE', priced)).toBe(250);
    expect(await marker('TRANSFER', priced)).toBe(300);
    const noTransfer = { market: priced.market, mint: priced.mint };
    expect(await marker('TRANSFER', noTransfer)).toBe(250);
    const mintOnly = { mint: priced.mint };
    expect(await marker('STAKE', mintOnly)).toBe(240);
    expect(await marker('TRANSFER', mintOnly)).toBe(240);
    // A transfer amount never applies to STAKE or UNSTAKE.
    expect(await marker('STAKE', { transfer: { anchor_sats: 300 }, mint: priced.mint })).toBe(240);
  });

  it('falls back to the validator constant when the config names no marker amount', async () => {
    const carrier = builderUtxo(wallet('78'.repeat(32), '1000000'));
    const bare = { mint: { p2a_marker_script: markerScript } };
    const planned = await planCommitChangeReveal({
      walletBrowser, operation: 'STAKE', carrier, config: bare, feeRateSatVb,
    });
    expect(planned.marker.sats).toBe(Number(walletBrowser.P2A_MARKER_SATS));
  });

  it('reports a balance too small for the reveal, with what is missing', async () => {
    const stub = {
      planProofCarrierCommit: () => ({
        commitChangeSats: '0', commitChangeScriptHex: taprootScript, commitFeeSats: '400', carrierSats: '300',
      }),
      estimateProofCarrierRevealFee: () => ({ estimatedVsize: 300, feeSats: '100' }),
      P2A_MARKER_SATS: 240n,
    } as unknown as Pick<WalletBrowser, 'planProofCarrierCommit' | 'estimateProofCarrierRevealFee' | 'P2A_MARKER_SATS'>;
    // 0 + 300 - 240 - 100 = -40 leaves nothing for the proof-bound change: 546 - (-40) sats are missing.
    await expect(planCommitChangeReveal({
      walletBrowser: stub, operation: 'STAKE', carrier: builderUtxo(wallet('22'.repeat(32), '1000000')), config,
      feeRateSatVb,
    })).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS', shortfallSats: '586' });
  });

  it('lets the validator refuse a carrier output that cannot pay its own commit', async () => {
    await expect(planCommitChangeReveal({
      walletBrowser, operation: 'STAKE', carrier: builderUtxo(wallet('23'.repeat(32), '50100')), config,
      feeRateSatVb,
    })).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  });

  it('refuses a config without the P2A marker', async () => {
    const carrier = builderUtxo(wallet('33'.repeat(32), '1000000'));
    await expect(planCommitChangeReveal({
      walletBrowser, operation: 'STAKE', carrier, config: { mint: {} }, feeRateSatVb,
    })).rejects.toMatchObject({ code: 'NODE_CONFIG_INCOMPLETE' });
  });
});

describe('where a STAKE, UNSTAKE or TRANSFER reveal is paid from', () => {
  const stakeConfig = {
    market: { carrier_commit_sats: 50_000 },
    transfer: { anchor_sats: 240 },
    mint: { p2a_marker_sats: 240, p2a_marker_script: markerScript },
  };
  const carrier = wallet('44'.repeat(32), '1000000');
  const separate = wallet('55'.repeat(32), '200000');

  it('uses the commit change when the wallet has a single output', async () => {
    const stake = await stakeRevealFunding({
      walletBrowser, operation: 'STAKE', carrier, funding: [], config: stakeConfig, feeRateSatVb,
    });
    expect(stake.builderFunding).toEqual({ fundingUtxos: [], revealFromCommitChange: true });
    expect(stake.outputs).toHaveLength(2);
    const transfer = await transferRevealFunding({
      walletBrowser, carrier, funding: [], config: stakeConfig, transferConfig: stakeConfig, feeRateSatVb,
    });
    expect(transfer.builderFunding).toEqual({ fundingUtxos: [], revealFromCommitChange: true });
  });

  it('keeps the separate funding output when the wallet has one', async () => {
    const stake = await stakeRevealFunding({
      walletBrowser, operation: 'UNSTAKE', carrier, funding: [separate], config: stakeConfig, feeRateSatVb,
    });
    expect(stake.builderFunding).toEqual({ fundingUtxos: [builderUtxo(separate)] });
    const transfer = await transferRevealFunding({
      walletBrowser, carrier, funding: [separate], config: stakeConfig, transferConfig: stakeConfig, feeRateSatVb,
    });
    expect(transfer.builderFunding).toEqual({ fundingUtxos: [builderUtxo(separate)] });
  });

  // At this fee rate an 8000-sat output cannot pay a reveal and leave nondust change, so only the carrier's
  // commit change can.
  const highFeeRate = 1_000;
  const bigCarrier = wallet('59'.repeat(32), '8000000');
  const dust = wallet('56'.repeat(32), '8000');

  it('pays STAKE and UNSTAKE from the commit change when the only other output is dust', async () => {
    for (const operation of ['STAKE', 'UNSTAKE'] as const) {
      const stake = await stakeRevealFunding({
        walletBrowser, operation, carrier: bigCarrier, funding: [dust], config: stakeConfig, feeRateSatVb: highFeeRate,
      });
      expect(stake.builderFunding).toEqual({ fundingUtxos: [], revealFromCommitChange: true });
      expect(stake.outputs).toHaveLength(2);
    }
  });

  it('pays a self-funded TRANSFER from the commit change when the only other output is dust', async () => {
    const transfer = await transferRevealFunding({
      walletBrowser, carrier: bigCarrier, funding: [dust], config: stakeConfig, transferConfig: stakeConfig,
      feeRateSatVb: highFeeRate,
    });
    expect(transfer.builderFunding).toEqual({ fundingUtxos: [], revealFromCommitChange: true });
    expect(transfer.changeOutput.sats).toBeGreaterThan(546);
  });

  it('reports the carrier path shortfall when the carrier alone cannot pay either', async () => {
    await expect(transferRevealFunding({
      walletBrowser, carrier: wallet('57'.repeat(32), '50100'), funding: [dust], config: stakeConfig,
      transferConfig: stakeConfig, feeRateSatVb: highFeeRate,
    })).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  });
});
