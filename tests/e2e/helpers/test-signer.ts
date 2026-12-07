// Test-only signing keys for injected wallets: BIP-137 message signatures (what UniSat and OKX return for an "ecdsa"
// signMessage) from a fixed private key, with the curve library the validator itself uses.
import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BITCOIN_MESSAGE_PREFIX = 'Bitcoin Signed Message:\n';
// BIP-137 header for a compressed key: 27 + 4 + recovery id.
const COMPRESSED_KEY_HEADER = 31;

// The validator's own dependencies (the frontend never bundles them for tests): in e2e1/node_modules, or hoisted to
// the validator workspace root.
export async function importValidatorDependency(path: string) {
  const validatorRoot = realpathSync('node_modules/zerosats-validator');
  for (const directory of [`${validatorRoot}/node_modules`, `${validatorRoot}/../node_modules`]) {
    if (existsSync(`${directory}/${path}`)) return import(pathToFileURL(`${directory}/${path}`).href);
  }
  throw new Error(`validator dependency ${path} is not installed`);
}

function varString(text: string): Buffer {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length >= 0xfd) throw new RangeError('test messages stay below 253 bytes');
  return Buffer.concat([Buffer.from([bytes.length]), bytes]);
}

function bitcoinMessageHash(message: string): Uint8Array {
  const payload = Buffer.concat([varString(BITCOIN_MESSAGE_PREFIX), varString(message)]);
  const first = createHash('sha256').update(payload).digest();
  return createHash('sha256').update(first).digest();
}

// deterministic: RFC 6979 like real wallets; otherwise a fresh random nonce for every call.
export async function bip137MessageSigner(privateKey: Uint8Array, deterministic = true) {
  const { secp256k1 } = await importValidatorDependency('@noble/curves/secp256k1.js');
  const { randomBytes } = await import('node:crypto');
  return (message: string) => {
    const options = { prehash: false, format: 'recovered', ...(deterministic ? {} : { extraEntropy: randomBytes(32) }) };
    const recovered: Uint8Array = secp256k1.sign(bitcoinMessageHash(message), privateKey, options);
    return Buffer.concat([Buffer.from([COMPRESSED_KEY_HEADER + recovered[0]]), recovered.subarray(1)]).toString('base64');
  };
}
