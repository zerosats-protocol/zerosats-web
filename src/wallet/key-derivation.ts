import {
  buildDerivationMessage,
  deriveSpendKeys,
  planKeyMigration,
  signDerivationMessageTwice,
} from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { compareMintBuyerPk } from 'zerosats-validator/consensus/browser';
import { loadDeriveMintOneTimeKeyFromSeed, loadDeriveSpendKeyIdentity } from './settlement-browser-loader';
import { isAllowedSigningOrigin } from '../node/official-origin';
import { setActiveDerivedWallet } from './derived-wallet-state';
export { clearActiveDerivedWallet, getActiveDerivedWallet } from './derived-wallet-state';

// The connected account: its Taproot address and the public key its extension reports.
export type SigningAccount = { address: string; publicKeyHex: string };

// The account to check the key signature against. An extension that does not answer gives an empty key: mainnet and the
// rehearsal refuse that wallet, signet goes on as before.
export async function readSigningAccount(
  wallet: { publicKey?(): Promise<string> }, address: string,
): Promise<SigningAccount> {
  try {
    return { address, publicKeyHex: await wallet.publicKey?.() ?? '' };
  } catch {
    return { address, publicKeyHex: '' };
  }
}

export type DerivedWallet = Awaited<ReturnType<typeof deriveSpendKeys>> &
  Awaited<ReturnType<typeof import('zerosats-validator/market-settlement-browser').deriveSpendKeyIdentity>>;

export async function deriveWalletCandidate(input: {
  origin: string;
  network: ZsatNetwork;
  signMessage: (message: string, algorithm: 'ecdsa') => string | Promise<string>;
  passphrase?: string;
  account?: SigningAccount;
}): Promise<{ message: string; result: DerivedWallet; accountWarning?: string } | {
  message: string;
  errorCode: string;
}> {
  const message = buildDerivationMessage({ network: input.network, purpose: 'spend-key-v1' });
  if (!isAllowedSigningOrigin(input.origin, input.network)) {
    return { message, errorCode: 'UNOFFICIAL_ORIGIN' };
  }
  const signed = await signDerivationMessageTwice({
    signMessage: (requestedMessage, algorithm) => {
      if (requestedMessage !== message) throw new Error('Validator signing message differs from the displayed text.');
      return input.signMessage(message, algorithm);
    },
    network: input.network,
    account: input.account,
  });
  if (!signed.ok || signed.signature === undefined) {
    return { message, errorCode: signed.code ?? 'WALLET_SIGNATURE_FAILED' };
  }
  const spendKeys = await deriveSpendKeys({ signature: signed.signature, passphrase: input.passphrase });
  const deriveSpendKeyIdentity = await loadDeriveSpendKeyIdentity();
  const identity = await deriveSpendKeyIdentity({
    spendSecret: spendKeys.spendSecret,
    viewPk: spendKeys.viewPk,
    network: input.network,
  });
  return { message, result: { ...spendKeys, ...identity },
    ...(signed.accountWarning ? { accountWarning: signed.accountWarning } : {}) };
}

// Only a connection activates keys. Settings migration previews must remain side-effect free.
export async function connectAndDeriveWallet(input: Parameters<typeof deriveWalletCandidate>[0]) {
  const derived = await deriveWalletCandidate(input);
  if ('result' in derived) setActiveDerivedWallet(derived.result);
  return derived;
}

export function createMigrationPlan(
  oldKeys: unknown,
  newKeys: unknown,
  notes: Record<string, number>,
  feeRateSatVb: number,
) {
  return planKeyMigration(oldKeys, newKeys, notes, feeRateSatVb);
}

export function validatePassphrasesMatch(first: string, second: string): boolean {
  return first === second;
}

export async function compareMintKeyForClaim(seedHex: string, keyIndex: number | bigint | string, onChainPk: string) {
  const deriveMintOneTimeKeyFromSeed = await loadDeriveMintOneTimeKeyFromSeed();
  const mintKey = await deriveMintOneTimeKeyFromSeed({ seedHex, keyIndex });
  return compareMintBuyerPk(mintKey.buyerPk, onChainPk);
}
