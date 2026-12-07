// Validator 08w ③: every builder returns a signingPlan entry for each input the wallet signs (relay drafts have
// none: the node funds and signs them). This maps it onto the UniSat and OKX toSignInputs as FRONTEND-NOTES 08w
// describes; the open points (leaf lookup, untweaked getPublicKey, autoFinalized) are in the wallet device checklist.
import type { PsbtSigningInput, WalletAdapter } from './adapters';
import { ACTIVE_NETWORK } from '../node/network';

export type SigningRole = 'funding' | 'carrier' | 'anchor-presig';

export type SigningPlanEntry = {
  psbtIndex: number;
  inputIndex: number;
  role: SigningRole;
  address?: string | null;
  scriptHex?: string | null;
  sighashType: number;
  tapLeafHashHex?: string;
  tapInternalKeyHex?: string;
  tapLeafScriptHex?: string;
  controlBlockHex?: string;
  outputKeyHex?: string;
  disableTweak: boolean;
};

// The account a nodes-mode wallet signs with: its address and its untweaked x-only key.
export type SigningAccount = { address: string; xOnlyPublicKeyHex: string; publicKeyHex: string };

// Funding inputs must be the account's own. A carrier output's internal key is the unspendable NUMS key and the
// account's key sits in its leaf (`<carrierSigningPubKey> OP_CHECKSIG …`), which the plan does not carry; the extension
// signs a script-path input only when the leaf holds its key, so a carrier locked to another key is refused there.
function assertOwnInput(entry: SigningPlanEntry, account: SigningAccount) {
  if (!Number.isSafeInteger(entry.inputIndex) || entry.inputIndex < 0) throw new TypeError('signing input index');
  if (!Number.isSafeInteger(entry.sighashType) || entry.sighashType < 0 || entry.sighashType > 0xff) {
    throw new TypeError('signing sighash type');
  }
  if (entry.role !== 'carrier' && entry.address !== undefined && entry.address !== account.address) {
    throw new Error('the PSBT asks this wallet to sign an input of another address');
  }
}

function toSigningInput(entry: SigningPlanEntry, account: SigningAccount): PsbtSigningInput {
  const sighashTypes = [entry.sighashType];
  // Script path with the original (untweaked) key; disableTweakSigner per the notes, never with useTweakedSigner.
  if (entry.role === 'carrier') {
    return { index: entry.inputIndex, publicKey: account.publicKeyHex, sighashTypes, disableTweakSigner: true };
  }
  return { index: entry.inputIndex, address: account.address, sighashTypes };
}

// The toSignInputs of one PSBT of a draft (anchor-presig entries index the draft's anchorPresignPsbts).
export function walletSigningInputs(
  plan: readonly SigningPlanEntry[],
  psbtIndex: number,
  account: SigningAccount,
  roles: readonly SigningRole[] = ['funding', 'carrier'],
): PsbtSigningInput[] {
  return plan
    .filter((entry) => entry.psbtIndex === psbtIndex && roles.includes(entry.role))
    .map((entry) => {
      assertOwnInput(entry, account);
      return toSigningInput(entry, account);
    });
}

const ALL_ROLES: readonly SigningRole[] = ['funding', 'carrier', 'anchor-presig'];

// Checked on the exact PSBTs the wallet is about to sign (describePsbt reads each one), not on the builder's plan, so a
// PSBT changed after it was built is caught: every carrier input must be a NUMS spend whose leaf is locked to this
// wallet's key. A carrier without its leaf, control block or output key is refused (fail closed); other inputs, and a
// relay-quoted draft with nothing for the wallet to sign, are not affected.
async function assertCarriersBelongToWallet(psbts: readonly string[], account: SigningAccount) {
  const { describePsbt } = await import('zerosats-validator/consensus/browser');
  const { isCarrierLeafForPubkey, isNumsCarrierSpend } = await import('zerosats-validator/wallet-browser');
  for (const psbt of psbts) {
    for (const entry of describePsbt(psbt, { network: ACTIVE_NETWORK }).signingPlan) {
      if (entry.role !== 'carrier') continue;
      const { tapLeafScriptHex, controlBlockHex, outputKeyHex } = entry;
      if (!tapLeafScriptHex || !controlBlockHex || !outputKeyHex
        || !isNumsCarrierSpend(controlBlockHex, tapLeafScriptHex, outputKeyHex)
        || !isCarrierLeafForPubkey(tapLeafScriptHex, account.xOnlyPublicKeyHex)) {
        throw Object.assign(new Error('Carrier input does not match this wallet.'), { code: 'CARRIER_INPUT_INVALID' });
      }
    }
  }
}

// Signs a builder's signingBatch (LIST: commit, reveal, then one anchor presignature per lot; signingPlan.psbtIndex
// indexes the whole batch) in one wallet prompt, or PSBT by PSBT when the wallet has no batch signing. PSBTs the
// wallet signs nothing in come back unchanged.
export async function signBatch(
  adapter: WalletAdapter,
  psbts: readonly string[],
  plan: readonly SigningPlanEntry[],
  account: SigningAccount,
): Promise<string[]> {
  await assertCarriersBelongToWallet(psbts, account);
  const inputs = psbts.map((_psbt, index) => walletSigningInputs(plan, index, account, ALL_ROLES));
  const toSign = psbts.map((psbt, index) => ({ psbt, index })).filter(({ index }) => inputs[index].length > 0);
  const signed = [...psbts];
  if (adapter.batchSigning && adapter.signPsbts) {
    const results = await adapter.signPsbts(toSign.map(({ psbt }) => psbt),
      toSign.map(({ index }) => ({ toSignInputs: inputs[index] })));
    if (results.length !== toSign.length) throw new Error('The wallet returned a different number of PSBTs.');
    toSign.forEach(({ index }, position) => { signed[index] = results[position]; });
    return signed;
  }
  if (!adapter.signPsbt) throw new Error('This wallet does not support PSBT signing.');
  for (const { psbt, index } of toSign) signed[index] = await adapter.signPsbt(psbt, { toSignInputs: inputs[index] });
  return signed;
}
