import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { NETWORK_MARKET_PARAMETERS, type ZsatNetwork } from 'zerosats-validator/consensus/params';
import { formatConstant } from '../src/docs/document-renderer';
import { mintEconomics, networkMintReferralMode } from '../src/mint/referral-mode';
import { mintParameters, mintStartHeight } from '../src/node/network-params';

// Loads vite.config.ts as a production build does, in a Node process of its own with the network in the environment.
// Tests that call the generator from Vitest cannot see which network its constants come from.
const READ_CHAPTERS = `
  const { loadConfigFromFile } = await import('vite');
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' }, 'vite.config.ts');
  const plugins = config.plugins.flat(Infinity).filter(Boolean);
  const docs = plugins.find((plugin) => plugin.name === 'zerosats-docs-markdown');
  const chapters = [];
  for (const id of ['reference', 'minting']) chapters.push(await docs.load('\\0virtual:zerosats-docs/en/' + id));
  console.log('CHAPTERS' + JSON.stringify(chapters));
  process.exit(0);
`;

function builtChapters(network: ZsatNetwork): [string, string] {
  const { ZSAT_EXTRA_SIGNET_ORIGINS: _unset, ...env } = process.env;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', READ_CHAPTERS],
    { encoding: 'utf8', env: { ...env, VITE_ZSAT_NETWORK: network } });
  const line = result.stdout.split('\n').find((text) => text.startsWith('CHAPTERS'));
  if (!line) throw new Error(result.stderr);
  return JSON.parse(line.slice('CHAPTERS'.length)) as [string, string];
}

describe('the constants of a documentation build', () => {
  it.each(['rehearsal', 'mainnet', 'signet'] as const)('are those of %s, not the default network\'s', (network) => {
    const [reference, minting] = builtChapters(network);
    const start = formatConstant(mintStartHeight(network), 'en');
    const expected = {
      MINT_START_HEIGHT: start,
      MINT_DURATION_BLOCKS: formatConstant(mintParameters(network).durationBlocks, 'en'),
      ZSAT_PER_SHARE: formatConstant(mintEconomics(networkMintReferralMode(network)).zsatPerShare, 'en'),
      MIN_STAKE_ZSAT: formatConstant(NETWORK_MARKET_PARAMETERS[network].minimumStakeAtomic / 100_000_000n, 'en'),
    };
    for (const [name, value] of Object.entries(expected)) {
      expect(reference, name).toContain(`>${name}</th><td class=\\"doc-number\\">${value}</td>`);
    }
    expect(minting).toContain(`data-constant=\\"MINT_START_HEIGHT\\">${start}</a>`);
  }, 60_000);
});
