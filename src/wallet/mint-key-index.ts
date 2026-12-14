import { ACTIVE_NETWORK } from '../node/network';
import { withMintKeyIndex } from './mint-key-reservation';
import type { WalletBrowser } from './wallet-browser-loader';

type BuiltMint = Awaited<ReturnType<WalletBrowser['buildMint']>>;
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


// Builds, checks and marks a MINT draft on the next key index no MINT of this wallet uses, then has it signed. When the
// wallet returns no signatures the index is free again for other tabs and the next page (mint-key-reservation.ts).
export async function signMintOnFreeKeyIndex<Signed>(walletBrowser: WalletBrowser,
  wallet: { ownerPk: string; scanIndex: number },
  steps: { build: (mintKeyIndex: number) => Promise<BuiltMint>; check: (draft: BuiltMint) => void;
    sign: (draft: BuiltMint) => Promise<Signed> }): Promise<Signed> {
  const { draft, releaseUnsigned } = await withMintKeyIndex({ network: ACTIVE_NETWORK, ownerPk: wallet.ownerPk },
    wallet.scanIndex, walletBrowser.MINT_KEY_SCAN_GAP_LIMIT, async (mintKeyIndex) => {
      const built = await steps.build(mintKeyIndex);
      // A stop before any signing request gives the draft's key index back (validator 97a1c6855); after one, it stays
      // used.
      checkUnsignedMint(walletBrowser, built, () => steps.check(built));
      walletBrowser.markMintKeyIndexSigning(built);
      return built;
    });
  try {
    return await steps.sign(draft);
  } catch (error) {
    releaseUnsigned();
    throw error;
  }
}
