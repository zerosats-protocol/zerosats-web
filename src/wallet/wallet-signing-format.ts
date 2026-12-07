import type { PsbtSigningInput } from './adapters';

export function extensionSigningInputs(inputs: PsbtSigningInput[]) {
  assertSigningInputs(inputs);
  return inputs.map(({ index, address, publicKey, sighashTypes, disableTweakSigner }) => {
    if (!address && !publicKey) throw new TypeError('Wallet signing inputs need an address or a public key.');
    return {
      index,
      ...(address ? { address } : { publicKey }),
      ...(sighashTypes ? { sighashTypes } : {}),
      ...(disableTweakSigner ? { disableTweakSigner: true } : {}),
    };
  });
}

export function batchSigningInputs(inputs: PsbtSigningInput[]) {
  return extensionSigningInputs(inputs).map(({ disableTweakSigner, ...input }) => (
    disableTweakSigner ? { ...input, useTweakedSigner: false } : input
  ));
}

export function base64ToHex(base64: string): string {
  return Array.from(atob(base64), (character) => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

export function hexToBase64(hex: string): string {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new TypeError('The wallet returned a PSBT that is not hex.');
  return btoa(hex.match(/../g)!.map((byte) => String.fromCharCode(Number.parseInt(byte, 16))).join(''));
}

export function assertSigningInputs(toSignInputs: PsbtSigningInput[], allowEmpty = false): void {
  if (!Array.isArray(toSignInputs) || (!allowEmpty && toSignInputs.length === 0)) {
    throw new TypeError('At least one wallet-owned PSBT input must be selected for signing.');
  }
}
