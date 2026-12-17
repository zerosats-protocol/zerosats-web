import { afterEach, describe, expect, it, vi } from 'vitest';
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import { PROOF_ARTIFACTS, proofArtifactsFor } from 'zerosats-validator/consensus/params';
import { walletNetworkParams } from '../src/build/network-params-plugin';
import { proofAssetFiles } from '../src/build/proof-assets-plugin';
import { checkNodeProtocolData } from '../src/node/protocol-check';

const pinned = (network: 'mainnet' | 'rehearsal') => (['transfer2x2Referral', 'claimOwner', 'hold'] as const)
  .flatMap((circuit) => (['wasm', 'zkey'] as const).map((kind) => proofArtifactsFor(network)[circuit][kind]))
  .filter((pin) => pin.file !== '');

describe('proving files per network', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('builds the test networks with the development files', () => {
    expect(proofAssetFiles('signet')).toHaveLength(6);
    expect(proofAssetFiles('signet').map((file) => file.pin.sha256)).toContain(PROOF_ARTIFACTS.claimOwner.zkey.sha256);
  });

  // The rehearsal's files lie in build/rehearsal/<circuit>/, the wasm next to the zkey; the paths named here were once
  // the development keys' for every network. The validator build these tests run on need not hold the files.
  it('takes the rehearsal files from its own directory', () => {
    const paths = proofAssetFiles('rehearsal').map((file) => file.sourcePath);
    expect(paths).toHaveLength(4);
    for (const path of paths) {
      expect(path).toMatch(/\/build\/rehearsal\/(?:claim-owner|transfer2x2-referral)\/[^/]+\.(?:wasm|zkey)$/u);
      expect(path).not.toContain('local-test');
    }
    expect(proofAssetFiles('signet').find((file) => file.publicName === 'claim-owner.wasm')?.sourcePath)
      .toMatch(/\/build\/claim-owner\/claim_owner_js\/claim_owner\.wasm$/u);
  });

  it('embeds no parameters for a network that has none', () => {
    expect(walletNetworkParams('mainnet')).toBeNull();
    expect(walletNetworkParams('signet')).not.toBeNull();
  });

  // The wallet builds transactions with the configuration and checks them against the code: an address that differs
  // would stop every rehearsal transaction.
  it("embeds the rehearsal's own addresses, the ones its code requires and signet's are not", () => {
    const config = walletNetworkParams('rehearsal')?.config as { mint: Record<string, unknown> } | undefined;
    const destinations = protocolDestinations('rehearsal');
    expect(Object.entries(destinations).filter(([, script]) => script === null)).toEqual([]);
    expect(checkNodeProtocolData({ config }, 'rehearsal')).toEqual({ ok: true });
    expect(config?.mint).toMatchObject({ treasury_script: destinations.treasuryScriptHex,
      voucher_payout_script: destinations.voucherPayoutScriptHex });
    const signet = Object.entries(protocolDestinations('signet')).filter(([name]) => name !== 'p2aScriptHex')
      .map(([, script]) => script);
    expect(Object.values(destinations).filter((script) => signet.includes(script))).toEqual([]);
  });

  it('never ships or loads a development key on mainnet or the rehearsal', async () => {
    const developmentKeys = proofAssetFiles('signet').filter((file) => file.publicName.endsWith('.zkey'))
      .map((file) => file.pin.sha256);
    for (const network of ['mainnet', 'rehearsal'] as const) {
      const files = proofAssetFiles(network);
      expect(files).toHaveLength(pinned(network).length);
      expect(files.filter((file) => developmentKeys.includes(file.pin.sha256))).toEqual([]);
      vi.stubEnv('VITE_ZSAT_NETWORK', network);
      vi.resetModules();
      const { createProofAssetLoader, PRODUCTION_PROOF_ASSETS } = await import('../src/wallet/proof-asset-loader');
      expect(developmentKeys).not.toContain(PRODUCTION_PROOF_ASSETS['claim-owner']?.zkey.sha256);
      const fetcher = vi.fn();
      if (pinned(network).length === 0) {
        await expect(createProofAssetLoader({ expectedAssets: PRODUCTION_PROOF_ASSETS, fetcher })('claim-owner', 'zkey'))
          .rejects.toThrow('No verified asset is configured');
        expect(fetcher).not.toHaveBeenCalled();
      }
    }
  });
});
