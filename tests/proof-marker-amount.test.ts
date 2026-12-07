import { describe, expect, it } from 'vitest';
import { proofMarkerSats, stakeRevealOutputs } from '../src/wallet/proof-reveal-change';

const markerScript = '51024e73';
const fundingUtxo = { amountSats: '1000000', scriptHex: `5120${'ab'.repeat(32)}` };

describe('the P2A marker amount of a proof carrier reveal', () => {
  it('follows the validator order: market then mint for STAKE and UNSTAKE, transfer first for TRANSFER', () => {
    const config = { transfer: { anchor_sats: 300 }, market: { p2a_marker_sats: 250 }, mint: { p2a_marker_sats: 240 } };
    expect(proofMarkerSats(config, 'STAKE', 1n)).toBe(250);
    expect(proofMarkerSats(config, 'UNSTAKE', 1n)).toBe(250);
    expect(proofMarkerSats(config, 'TRANSFER', 1n)).toBe(300);
    expect(proofMarkerSats({ market: config.market, mint: config.mint }, 'TRANSFER', 1n)).toBe(250);
    expect(proofMarkerSats({ mint: config.mint }, 'TRANSFER', 1n)).toBe(240);
    expect(proofMarkerSats({}, 'STAKE', 240n)).toBe(240);
  });

  it('puts the market marker amount in the STAKE reveal outputs and takes it out of the change', () => {
    const config = {
      market: { carrier_commit_sats: 50_000, p2a_marker_sats: 250 },
      transfer: { anchor_sats: 300 },
      mint: { p2a_marker_sats: 240, p2a_marker_script: markerScript },
    };
    const withMarket = stakeRevealOutputs(config, fundingUtxo, 3);
    const mintOnly = stakeRevealOutputs({ ...config, market: { carrier_commit_sats: 50_000 } }, fundingUtxo, 3);
    expect(withMarket[0]).toEqual({ sats: 250, scriptHex: markerScript });
    expect(mintOnly[0]).toEqual({ sats: 240, scriptHex: markerScript });
    // The 10 sats the market marker takes more come out of the change.
    expect(mintOnly[1].sats - withMarket[1].sats).toBe(10);
  });
});
