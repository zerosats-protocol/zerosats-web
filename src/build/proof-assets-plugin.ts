// Serves the proving files (wasm, zkey) as static same-origin files outside the JS bundle: from the validator's build
// directory in the dev server, copied into the output directory by a build. Which files, their sizes and sha256 come
// from the validator's table for the network; a file that differs from its pin stops the build. A file the table does
// not name (mainnet's until its keys exist, and the hold circuit's on mainnet and the rehearsal) is left out.
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { proofArtifactsFor, type ZsatNetwork } from 'zerosats-validator/consensus/params';
import { proofFilesDir } from 'zerosats-validator/proof-key-files';

const PUBLIC_DIRECTORY = 'proof-assets';

type ArtifactPin = { file: string; bytes: number; sha256: string };

// Circuit name in the URL (see src/wallet/proof-asset-loader.ts) → its pins and its validator build directory.
const CIRCUITS = [
  { circuit: 'transfer2x2-referral', artifact: 'transfer2x2Referral' },
  { circuit: 'claim-owner', artifact: 'claimOwner' },
  { circuit: 'hold', artifact: 'hold' },
] as const;

type ProofAssetFile = { publicName: string; sourcePath: string; pin: ArtifactPin };

// Each key set has its own directory (proofFilesDir). The test networks' is where the circuits were compiled, and
// circom puts the witness generator in <name>_js/<name>.wasm there; an installed key set has it next to the zkey.
function sourcePaths(circuit: typeof CIRCUITS[number]['circuit'], network: ZsatNetwork,
  pins: { wasm: ArtifactPin; zkey: ArtifactPin }) {
  const directory = proofFilesDir(circuit, network);
  const compiled = network === 'regtest' || network === 'signet';
  return {
    wasm: join(directory, compiled ? `${basename(pins.wasm.file, '.wasm')}_js` : '.', pins.wasm.file),
    zkey: join(directory, pins.zkey.file),
  };
}

export function proofAssetFiles(network: ZsatNetwork): ProofAssetFile[] {
  const artifacts = proofArtifactsFor(network);
  return CIRCUITS.flatMap(({ circuit, artifact }) => {
    const pins = artifacts[artifact];
    const paths = sourcePaths(circuit, network, pins);
    return (['wasm', 'zkey'] as const).filter((kind) => pins[kind].file !== '').map((kind) => ({
      publicName: `${circuit}.${kind}`,
      sourcePath: paths[kind],
      pin: pins[kind],
    }));
  });
}

function assertMatchesPin(file: ProofAssetFile) {
  const bytes = readFileSync(file.sourcePath);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.byteLength !== file.pin.bytes || sha256 !== file.pin.sha256) {
    throw new Error(`${file.sourcePath} differs from its pin (${file.pin.file})`);
  }
}

export function createProofAssetsPlugin(options: { includeInBuild: boolean; network: ZsatNetwork }): Plugin {
  let outDir = 'dist';
  return {
    name: 'zerosats-proof-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      const files = new Map(proofAssetFiles(options.network).map((file) => [
        `/${PUBLIC_DIRECTORY}/${file.publicName}`, file,
      ]));
      server.middlewares.use((request, response, next) => {
        const file = files.get(new URL(request.url ?? '/', 'http://localhost').pathname);
        if (!file) return next();
        response.setHeader('Content-Type', file.publicName.endsWith('.wasm')
          ? 'application/wasm'
          : 'application/octet-stream');
        response.setHeader('Content-Length', String(statSync(file.sourcePath).size));
        createReadStream(file.sourcePath).pipe(response);
      });
    },
    closeBundle() {
      if (!options.includeInBuild) return;
      mkdirSync(join(outDir, PUBLIC_DIRECTORY), { recursive: true });
      for (const file of proofAssetFiles(options.network)) {
        assertMatchesPin(file);
        copyFileSync(file.sourcePath, join(outDir, PUBLIC_DIRECTORY, file.publicName));
      }
    },
  };
}
