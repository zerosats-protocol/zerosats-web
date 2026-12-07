// The regtest wallet's signer: Bitcoin Core signs the wallet's own inputs, and a per-session key signs the proof
// carrier inputs (the role a browser wallet plays on signet).
import { validator } from './regtest-paths';

export async function signPsbt(
  this: any,
  psbtBase64: unknown,
  toSignInputs: unknown,
  carrierInputIndexes: unknown = [],
) {
  validateSignRequest(psbtBase64, toSignInputs, Array.isArray(carrierInputIndexes) && carrierInputIndexes.length > 0);
  for (const input of toSignInputs as any[]) {
    const addressInfo = await this.rpc('getaddressinfo', input.address, this.firstWallet);
    if (!addressInfo.ismine) throw new TypeError('toSignInputs contains an input not owned by the wallet');
  }
  validateCarrierIndexes(carrierInputIndexes);
  const result = await this.rpc('walletprocesspsbt', psbtBase64, true, 'ALL', true, false, this.firstWallet);
  if (!result?.psbt) throw new Error('Bitcoin Core did not return a signed PSBT');
  const walletSignedPsbt = await signCarrierInputs(this, result.psbt, carrierInputIndexes as number[]);
  await assertPsbtInputSignatures(
    this,
    walletSignedPsbt,
    toSignInputs as any[],
    carrierInputIndexes as number[],
  );
  return walletSignedPsbt;
}

function validateSignRequest(
  psbtBase64: unknown,
  toSignInputs: unknown,
  carrierOnly: boolean,
): asserts psbtBase64 is string {
  if (typeof psbtBase64 !== 'string' || psbtBase64.length === 0 || psbtBase64.length > 500_000) {
    throw new TypeError('PSBT base64 is missing or exceeds the 500000 character limit');
  }
  if (!Array.isArray(toSignInputs) || toSignInputs.length > 20 || (!carrierOnly && toSignInputs.length === 0)) {
    throw new TypeError('toSignInputs must contain at most 20 wallet-owned inputs');
  }
  for (const input of toSignInputs) {
    if (!Number.isSafeInteger(input?.index) || input.index < 0 || typeof input.address !== 'string') {
      throw new TypeError('toSignInputs contains an invalid wallet input');
    }
  }
}

export async function getCarrierSigner(runtime: any) {
  if (runtime.carrierSigner) return runtime.carrierSigner;
  const signerModule = await import(`${validator}/node_modules/@scure/btc-signer/index.js`);
  const privateKey = signerModule.utils.randomPrivateKeyBytes();
  const publicKey = signerModule.utils.pubSchnorr(privateKey);
  runtime.carrierSigner = {
    privateKey,
    publicKey,
    publicKeyHex: Buffer.from(publicKey).toString('hex'),
    Transaction: signerModule.Transaction,
    SigHash: signerModule.SigHash,
  };
  return runtime.carrierSigner;
}

async function signCarrierInputs(runtime: any, psbtBase64: string, inputIndexes: number[]) {
  if (inputIndexes.length === 0) return psbtBase64;
  const signer = await getCarrierSigner(runtime);
  const transaction = signer.Transaction.fromPSBT(Buffer.from(psbtBase64, 'base64'));
  for (const inputIndex of inputIndexes) {
    const input = transaction.getInput(inputIndex);
    const hasExpectedLeaf = input.tapLeafScript?.some((entry: any) => {
      const script = entry[1].subarray(0, -1);
      return script.length >= 34 && script[0] === 32
        && Buffer.from(script.subarray(1, 33)).equals(Buffer.from(signer.publicKey))
        && script[33] === 0xac;
    });
    if (!hasExpectedLeaf) throw new TypeError('carrier input does not contain the session signer leaf');
    if (!transaction.signIdx(signer.privateKey, inputIndex, [signer.SigHash.ALL])) {
      throw new Error('regtest carrier signer did not sign its designated input');
    }
  }
  return Buffer.from(transaction.toPSBT()).toString('base64');
}

async function assertPsbtInputSignatures(
  runtime: any,
  psbtBase64: string,
  toSignInputs: any[],
  carrierInputIndexes: number[],
) {
  const decoded = await runtime.rpc('decodepsbt', psbtBase64);
  const analysis = await runtime.rpc('analyzepsbt', psbtBase64);
  for (const { index } of toSignInputs) {
    const input = decoded.inputs[index];
    const hasWalletSignature = Object.keys(input?.partial_signatures ?? {}).length > 0
      || !!input?.taproot_key_path_sig || (input?.taproot_script_path_sigs?.length ?? 0) > 0;
    if (!hasWalletSignature) throw new Error(`wallet signature missing for PSBT input ${index}`);
  }
  for (const index of carrierInputIndexes) {
    const input = decoded.inputs[index];
    if (!(input?.taproot_script_path_sigs?.length > 0)) {
      throw new Error(`carrier script signature missing for PSBT input ${index}`);
    }
  }
  if (analysis.inputs.length !== decoded.inputs.length) {
    throw new Error('PSBT analysis input count differs from decoded input count');
  }
  for (const [index, input] of decoded.inputs.entries()) {
    const hasSignature = Object.keys(input?.partial_signatures ?? {}).length > 0
      || !!input?.taproot_key_path_sig || (input?.taproot_script_path_sigs?.length ?? 0) > 0;
    const nextAction = analysis.inputs[index]?.next;
    if (!hasSignature || !['updater', 'finalizer', 'extractor'].includes(nextAction)) {
      throw new Error(`PSBT input ${index} signature state is incomplete (${nextAction ?? 'unknown'})`);
    }
  }
}

function validateCarrierIndexes(value: unknown): asserts value is number[] {
  if (!Array.isArray(value) || value.length > 4
    || value.some((index) => !Number.isSafeInteger(index) || index < 0)) {
    throw new TypeError('carrierInputIndexes must contain at most four nonnegative input indexes');
  }
}
