// Proving files for the browser provers, read through the sha256-pinned loader and its Cache Storage.
import {
  createProofAssetLoader,
  PRODUCTION_PROOF_ASSETS,
  type ProofAssetFile,
  type ProofCircuit,
} from './proof-asset-loader';

const loadProofAsset = createProofAssetLoader({
  expectedAssets: PRODUCTION_PROOF_ASSETS,
  cacheStorage: globalThis.caches,
});

export function proofBytes(circuit: ProofCircuit, file: ProofAssetFile): Promise<Uint8Array> {
  return loadProofAsset(circuit, file);
}
