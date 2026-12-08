import type { WalletBrowser } from './wallet-browser-loader';

type MintDraft = Parameters<WalletBrowser['releaseUnsignedMintKeyIndex']>[0];

// The checks a MINT draft passes before any signing request. A failed check gives the draft's key index back
// (validator 97a1c6855) and throws its own error, also when giving the index back fails (twenty-fifth review L-2):
// the user must see why the MINT stopped, such as MINT_REFERRAL_CHANGED, which turns back into the confirmation.
export function checkUnsignedMint(walletBrowser: Pick<WalletBrowser, 'releaseUnsignedMintKeyIndex'>, draft: MintDraft,
  checks: () => void): void {
  try {
    checks();
  } catch (error) {
    try {
      walletBrowser.releaseUnsignedMintKeyIndex(draft);
    } catch {
      // The index stays held until the page reloads; the check's error is the one to show.
    }
    throw error;
  }
}

