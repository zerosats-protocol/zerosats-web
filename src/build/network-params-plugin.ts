// The wallet's own protocol parameters for the active network (validator 08w ①): the network config and the fixed
// verification keys, read from the validator package at build time and embedded as the module
// `virtual:zsat-network-params`. The browser builds every statusView with these, never with a node's.
// verifyStatusViewAgainstParams then checks them against the pinned protocol values.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const MODULE_ID = 'virtual:zsat-network-params';
const RESOLVED_ID = `\0${MODULE_ID}`;
const validatorRoot = resolve(process.cwd(), 'node_modules/zerosats-validator');
// Mainnet has no config until the M12 ceremony; a mainnet build gets null and cannot build transactions.
const CONFIG_FILES: Record<string, string | null> = {
  regtest: 'config.json',
  signet: 'config.signet.json',
  mainnet: null,
};

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(validatorRoot, path), 'utf8'));
}

export function createNetworkParamsPlugin(network: string): Plugin {
  return {
    name: 'zerosats-network-params',
    resolveId(id) {
      return id === MODULE_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const configFile = CONFIG_FILES[network];
      if (configFile === undefined) throw new Error(`no network parameters for ${network}`);
      const transfer = readJson('build/transfer2x2-referral/verification_key.json');
      const params = configFile === null ? null : {
        config: readJson(configFile),
        // STAKE and LIST are proven with the TRANSFER circuit.
        proofKeys: {
          claimOwner: readJson('build/claim-owner/verification_key.json'),
          transfer,
          stake: transfer,
          listing: transfer,
        },
      };
      return `export default ${JSON.stringify(params)};`;
    },
  };
}
