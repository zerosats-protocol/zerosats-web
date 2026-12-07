import { RegtestWalletAdapter } from './adapters';
import { prepareSigning, signPreparedPsbt, type PreparedSigning } from './psbt-confirmation';

// A dev-server draft after prepareSigning: what the confirmation screen shows is exactly what gets signed.
export type RegtestDraft = {
  draftId: string;
  prepared: PreparedSigning[];
  toSignInputs: { index: number; address: string }[][];
  carrierInputIndexes: number[][];
};

export function prepareRegtestDraft(built: {
  draftId: string;
  psbts: string[];
  toSignInputs: { index: number; address: string }[][];
  carrierInputIndexes: number[][];
}): RegtestDraft {
  return {
    draftId: built.draftId,
    prepared: built.psbts.map((psbtBase64) => prepareSigning(psbtBase64, { network: 'regtest' })),
    toSignInputs: built.toSignInputs,
    carrierInputIndexes: built.carrierInputIndexes,
  };
}

export function signRegtestDraft(draft: RegtestDraft): Promise<string[]> {
  const adapter = new RegtestWalletAdapter();
  return Promise.all(draft.prepared.map((prepared, index) => signPreparedPsbt(adapter, prepared, {
    toSignInputs: draft.toSignInputs[index] ?? [],
    regtestCarrierInputIndexes: draft.carrierInputIndexes[index] ?? [],
  })));
}
