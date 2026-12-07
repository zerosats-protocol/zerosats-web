// Serves the proving files (wasm, zkey) as static same-origin files outside the JS bundle: from the validator's build
// directory in the dev server, copied into the output directory by a build. Which files, their sizes and sha256 come
// from the validator's PROOF_ARTIFACTS; a file that differs from its pin stops the build.
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { PROOF_ARTIFACTS } from 'zerosats-validator/consensus/params';

const PUBLIC_DIRECTORY = 'proof-assets';
const validatorBuild = resolve(process.cwd(), 'node_modules/zerosats-validator/build');

type ArtifactPin = { file: string; bytes: number; sha256: string };

// Circuit name in the URL (see src/wallet/proof-asset-loader.ts) → its pins and its validator build directory.
const CIRCUITS = [
  { circuit: 'transfer2x2-referral', directory: 'transfer2x2-referral', pins: PROOF_ARTIFACTS.transfer2x2Referral },
  { circuit: 'claim-owner', directory: 'claim-owner', pins: PROOF_ARTIFACTS.claimOwner },
  { circuit: 'hold', directory: 'hold', pins: PROOF_ARTIFACTS.hold },
] as const;

type ProofAssetFile = { publicName: string; sourcePath: string; pin: ArtifactPin };

// snarkjs puts the witness generator in <name>_js/<name>.wasm next to the zkey.
function sourcePaths(directory: string, pins: { wasm: ArtifactPin; zkey: ArtifactPin }) {
  const wasmDirectory = `${basename(pins.wasm.file, '.wasm')}_js`;
  return {
    wasm: join(validatorBuild, directory, wasmDirectory, pins.wasm.file),
    zkey: join(validatorBuild, directory, pins.zkey.file),
  };
}

export function proofAssetFiles(): ProofAssetFile[] {
  return CIRCUITS.flatMap(({ circuit, directory, pins }) => {
    const paths = sourcePaths(directory, pins);
    return (['wasm', 'zkey'] as const).map((kind) => ({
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
    throw new Error(`${file.sourcePath} differs from PROOF_ARTIFACTS (${file.pin.file})`);
  }
}

export function createProofAssetsPlugin(options: { includeInBuild: boolean }): Plugin {
  let outDir = 'dist';
  return {
    name: 'zerosats-proof-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      const files = new Map(proofAssetFiles().map((file) => [`/${PUBLIC_DIRECTORY}/${file.publicName}`, file]));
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
      for (const file of proofAssetFiles()) {
        assertMatchesPin(file);
        copyFileSync(file.sourcePath, join(outDir, PUBLIC_DIRECTORY, file.publicName));
      }
    },
  };
}
