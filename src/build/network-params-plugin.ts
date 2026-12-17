// The wallet's own protocol parameters for the active network (validator 08w ①): the network config and the fixed
// verification keys, read from the validator package at build time and embedded as the module
// `virtual:zsat-network-params`. The browser builds every statusView with these, never with a node's.
// verifyStatusViewAgainstParams then checks them against the pinned protocol values.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { verificationKeyPathFor } from 'zerosats-validator/proof-key-files';

const MODULE_ID = 'virtual:zsat-network-params';
const RESOLVED_ID = `\0${MODULE_ID}`;
const validatorRoot = resolve(process.cwd(), 'node_modules/zerosats-validator');
// Mainnet has no config yet; a mainnet build gets null and cannot build transactions. The rehearsal
// has one, with its own proof keys, and gets null while its treasury is not filled in.
const CONFIG_FILES: Record<ZsatNetwork, string | null> = {
  regtest: 'config.json',
  signet: 'config.signet.json',
  mainnet: null,
  rehearsal: 'config.rehearsal.json',
};

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

// The network's config and its own verification keys; null while the network cannot build transactions.
export function walletNetworkParams(network: ZsatNetwork) {
  const configFile = CONFIG_FILES[network];
  if (configFile === undefined) throw new Error(`no network parameters for ${network}`);
  if (configFile === null) return null;
  const config = readJson(join(validatorRoot, configFile)) as { mint: { treasury_script?: unknown } };
  if (!config.mint.treasury_script) return null;
  const transfer = readJson(verificationKeyPathFor('transfer2x2-referral', network));
  return {
    config,
    // STAKE and LIST are proven with the TRANSFER circuit.
    proofKeys: {
      claimOwner: readJson(verificationKeyPathFor('claim-owner', network)),
      transfer,
      stake: transfer,
      listing: transfer,
    },
  };
}

export function createNetworkParamsPlugin(network: ZsatNetwork): Plugin {
  return {
    name: 'zerosats-network-params',
    resolveId(id) {
      return id === MODULE_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      return `export default ${JSON.stringify(walletNetworkParams(network))};`;
    },
  };
}
