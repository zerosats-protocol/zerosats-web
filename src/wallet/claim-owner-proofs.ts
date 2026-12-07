// claim_owner proofs for a CLAIM: one per owner whose records it claims, all bound to the same claimPayloadHash.
import { proofBytes } from './proof-sources';
import { loadWalletBrowser } from './wallet-browser-loader';

export async function proveClaimOwners(
  owners: readonly { ownerId: string; spendSecret: string }[],
  claimPayloadHash: string,
  verificationKey: unknown,
) {
  const { createClaimOwnerProofInBrowser } = await loadWalletBrowser();
  const wasm = await proofBytes('claim-owner', 'wasm');
  const zkey = await proofBytes('claim-owner', 'zkey');
  const proofResults = [];
  for (const owner of owners) {
    const proof = await createClaimOwnerProofInBrowser({
      ownerId: owner.ownerId,
      claimPayloadHash,
      spendSecret: owner.spendSecret,
      wasmUrl: wasm,
      zkeyUrl: zkey,
      verificationKey,
    });
    proofResults.push({ ownerId: owner.ownerId, proof });
  }
  return proofResults;
}
