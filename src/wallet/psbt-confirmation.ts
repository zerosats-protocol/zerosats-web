import { describePsbt, type ZsatNetwork } from 'zerosats-validator/consensus/browser';
import type { WalletAdapter, PsbtSigningOptions } from './adapters';

export type PsbtOutputDescription = ReturnType<typeof describePsbt>[number];
export type PreparedSigning = {
  psbtBase64: string;
  outputs: readonly PsbtOutputDescription[];
  // Miner fee of this exact PSBT; null when describePsbt cannot see every input value.
  feeSats: string | null;
};

const preparedPsbtBytes = new WeakMap<PreparedSigning, string>();

export function prepareSigning(
  psbtBase64: string,
  options: { network: ZsatNetwork; ownScriptHexes?: string[] },
): PreparedSigning {
  const described = describePsbt(psbtBase64, options);
  const outputs = described.map((output) => Object.freeze({ ...output }));
  const prepared = Object.freeze({ psbtBase64, outputs: Object.freeze(outputs), feeSats: described.feeSats });
  preparedPsbtBytes.set(prepared, psbtBase64);
  return prepared;
}

export async function signPreparedPsbt(
  adapter: WalletAdapter,
  prepared: PreparedSigning,
  options: PsbtSigningOptions,
): Promise<string> {
  const describedPsbt = preparedPsbtBytes.get(prepared);
  if (describedPsbt === undefined || describedPsbt !== prepared.psbtBase64) {
    throw new TypeError('PSBT changed after its outputs were prepared for confirmation.');
  }
  if (!adapter.signPsbt) throw new Error('This wallet does not support PSBT signing.');
  return adapter.signPsbt(describedPsbt, options);
}
