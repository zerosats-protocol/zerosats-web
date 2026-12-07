import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveRefundSpendSecretFromSeed } from 'zerosats-validator/market-key-derivation-browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { createTaprootTestWallet } from '../e2e/helpers/taproot-test-wallet';

// A wallet's keys as the site derives them from its signature, for a test Bitcoin key filled with `fill`.
export async function testKeyWallet(fill: number) {
  const bitcoinWallet = await createTaprootTestWallet(new Uint8Array(32).fill(fill));
  const keys = await deriveSpendKeys({ signature: await bitcoinWallet.signMessage(buildDerivationMessage({
    network: 'regtest', purpose: 'spend-key-v1' })) });
  const identity = await deriveSpendKeyIdentity({ spendSecret: keys.spendSecret, viewPk: keys.viewPk,
    network: 'regtest' });
  return { seed: keys.seed, spendSecret: keys.spendSecret, viewPk: keys.viewPk, viewSecret: keys.viewSecret,
    ownerPk: String(identity.ownerPk) };
}

// The owner of a note held by the wallet's seed refund identity `keyIndex` (a CANCEL refund or an UNSTAKE release).
export async function refundOwnerPk(wallet: { seed: string; viewPk: string }, keyIndex: number): Promise<string> {
  const { refundSpendSecret } = await deriveRefundSpendSecretFromSeed({ seedHex: wallet.seed, keyIndex });
  return String((await deriveSpendKeyIdentity({ spendSecret: refundSpendSecret, viewPk: wallet.viewPk,
    network: 'regtest' })).ownerPk);
}
