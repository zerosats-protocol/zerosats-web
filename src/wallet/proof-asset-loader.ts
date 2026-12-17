import { proofArtifactsFor } from 'zerosats-validator/consensus/params';
import { ACTIVE_NETWORK } from '../node/network';

export type ProofCircuit = 'transfer2x2-referral' | 'hold' | 'claim-owner';
// Each circuit needs its witness generator (wasm) and its proving key (zkey).
export type ProofAssetFile = 'wasm' | 'zkey';

export type ProofAsset = {
  sha256: string;
  expectedBytes: number;
};

export type ProofAssetTable = Partial<Record<ProofCircuit, Record<ProofAssetFile, ProofAsset>>>;

export type ProofAssetProgress = {
  circuit: ProofCircuit;
  file: ProofAssetFile;
  receivedBytes: number;
  expectedBytes: number;
};

export type ProofAssetLoaderOptions = {
  expectedAssets: ProofAssetTable;
  fetcher?: typeof fetch;
  cacheStorage?: CacheStorage;
};

function pinAsset(pin: { file: string; bytes: number; sha256: string }): ProofAsset {
  return { expectedBytes: pin.bytes, sha256: pin.sha256 };
}

// Source of truth is the validator's consensus/params export (08h3). Each network has its own entries: mainnet's are
// empty until its keys exist, and the loader refuses an empty entry, so no site proves with another's keys.
const PROOF_ARTIFACTS = proofArtifactsFor(ACTIVE_NETWORK);
export const PRODUCTION_PROOF_ASSETS: ProofAssetTable = {
  'transfer2x2-referral': {
    wasm: pinAsset(PROOF_ARTIFACTS.transfer2x2Referral.wasm),
    zkey: pinAsset(PROOF_ARTIFACTS.transfer2x2Referral.zkey),
  },
  'claim-owner': {
    wasm: pinAsset(PROOF_ARTIFACTS.claimOwner.wasm),
    zkey: pinAsset(PROOF_ARTIFACTS.claimOwner.zkey),
  },
  hold: {
    wasm: pinAsset(PROOF_ARTIFACTS.hold.wasm),
    zkey: pinAsset(PROOF_ARTIFACTS.hold.zkey),
  },
};

const CACHE_NAME = 'zerosats-proof-assets-v1';

// The expected hash is part of the URL and so of the cache key: a new ceremony zkey is a different entry.
function assetUrl(circuit: ProofCircuit, file: ProofAssetFile, sha256: string): string {
  return `/proof-assets/${circuit}.${file}?sha256=${sha256}`;
}

function hasValidAsset(asset: ProofAsset | undefined): asset is ProofAsset {
  return !!asset
    && /^[a-f0-9]{64}$/.test(asset.sha256)
    && Number.isSafeInteger(asset.expectedBytes)
    && asset.expectedBytes > 0;
}

async function digestSha256(bytes: Uint8Array): Promise<string> {
  const digestInput = Uint8Array.from(bytes);
  const digest = await crypto.subtle.digest('SHA-256', digestInput.buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function responseBytes(response: Response): Promise<Uint8Array> {
  if (!response.ok) {
    throw new Error('PROOF_ASSET_FETCH_FAILED: Asset request failed.');
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function streamedResponseBytes(
  response: Response,
  circuit: ProofCircuit,
  file: ProofAssetFile,
  expectedBytes: number,
  onProgress: (progress: ProofAssetProgress) => void,
): Promise<Uint8Array> {
  if (!response.ok) {
    throw new Error('PROOF_ASSET_FETCH_FAILED: Asset request failed.');
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onProgress({ circuit, file, receivedBytes: bytes.byteLength, expectedBytes });
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) {
      break;
    }
    chunks.push(result.value);
    receivedBytes += result.value.byteLength;
    onProgress({ circuit, file, receivedBytes, expectedBytes });
  }
  const bytes = new Uint8Array(receivedBytes);
  let byteOffset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, byteOffset);
    byteOffset += chunk.byteLength;
  }
  return bytes;
}

async function fetchVerifiedAsset(
  circuit: ProofCircuit,
  file: ProofAssetFile,
  asset: ProofAsset,
  fetcher: typeof fetch,
  onProgress: (progress: ProofAssetProgress) => void,
): Promise<Uint8Array> {
  const response = await fetcher(assetUrl(circuit, file, asset.sha256));
  const bytes = await streamedResponseBytes(response, circuit, file, asset.expectedBytes, onProgress);
  const actualHash = await digestSha256(bytes);
  if (actualHash !== asset.sha256) {
    throw new Error('PROOF_ASSET_HASH_MISMATCH: Downloaded asset failed SHA-256 verification.');
  }
  return bytes;
}

async function readVerifiedCache(
  cache: Cache,
  url: string,
  asset: ProofAsset,
): Promise<Uint8Array | null> {
  const cachedResponse = await cache.match(url);
  if (!cachedResponse) {
    return null;
  }
  const bytes = await responseBytes(cachedResponse);
  const actualHash = await digestSha256(bytes);
  if (actualHash === asset.sha256) {
    return bytes;
  }
  await cache.delete(url);
  return null;
}

export function createProofAssetLoader(options: ProofAssetLoaderOptions) {
  const fetcher = options.fetcher ?? fetch;

  return async function loadProofAsset(
    circuit: ProofCircuit,
    file: ProofAssetFile,
    onProgress: (progress: ProofAssetProgress) => void = () => undefined,
  ): Promise<Uint8Array> {
    const asset = options.expectedAssets[circuit]?.[file];
    if (!hasValidAsset(asset)) {
      throw new Error('PROOF_ASSET_UNKNOWN_CIRCUIT: No verified asset is configured for this circuit.');
    }
    const url = assetUrl(circuit, file, asset.sha256);
    let cache: Cache | undefined;
    try {
      cache = await options.cacheStorage?.open(CACHE_NAME);
    } catch (error) {
      cache = undefined;
    }
    if (cache) {
      try {
        const cachedBytes = await readVerifiedCache(cache, url, asset);
        if (cachedBytes) {
          onProgress({ circuit, file, receivedBytes: cachedBytes.byteLength, expectedBytes: asset.expectedBytes });
          return cachedBytes;
        }
      } catch (error) {
        cache = undefined;
      }
    }
    const bytes = await fetchVerifiedAsset(circuit, file, asset, fetcher, onProgress);
    if (cache) {
      try {
        await cache.put(url, new Response(bytes.slice()));
      } catch (error) {
        cache = undefined;
      }
    }
    return bytes;
  };
}

