// Regtest MINT built in the browser with the validator's buildMint and broadcast through the regtest node; the dev
// server lends its wallet (UTXOs, signing) and mines.
import { MAX_MINT_SHARES_PER_TX } from 'zerosats-validator/consensus/params';
import { getRegtestSeedHex, regtestRequest, republishRegtestStatus } from './regtest-client';
import { finalizeAndBroadcast, loadWalletContext, walletSigning, withoutAddress } from './regtest-browser-tx';
import { regtestWallet, type UnclaimedMint } from './regtest-wallet-state';
import { loadWalletBrowser } from './wallet-browser-loader';

const pendingMints = new Map<string, UnclaimedMint>();

export async function buildRegtestMint(shares: number) {
  if (!Number.isSafeInteger(shares) || shares < 1 || shares > MAX_MINT_SHARES_PER_TX) {
    throw new RangeError(`mint shares must be between 1 and ${MAX_MINT_SHARES_PER_TX}`);
  }
  const context = await loadWalletContext();
  const [funding, carrier] = context.fundingUtxos;
  const walletBrowser = await loadWalletBrowser();
  const keyIndex = regtestWallet.nextMintKeyIndex;
  const draft = await walletBrowser.buildMint({
    requestedShares: shares,
    fundingUtxos: [withoutAddress(funding)],
    carrierFundingUtxo: withoutAddress(carrier),
    carrierSigningPubKeyHex: context.carrierSigningPubKeyHex,
    feeRateSatVb: context.feeRateSatVb,
    statusView: context.statusView,
    walletSeedHex: getRegtestSeedHex(),
    mintKeyIndex: keyIndex,
  });
  // The draft goes to signing at once: its key index stays used (validator 97a1c6855), as before.
  walletBrowser.markMintKeyIndexSigning(draft);
  const signing = walletSigning(draft);
  pendingMints.set(signing.draftId, { keyIndex, buyerPk: String(draft.decodedPayload.buyerPk), shares });
  return signing;
}

export async function finalizeRegtestMint(draftId: string, signedPsbts: string[]) {
  const pending = pendingMints.get(draftId);
  if (!pending) throw new Error('unknown MINT draft');
  const result = await finalizeAndBroadcast(signedPsbts);
  const txid = result.broadcast.txids.at(-1) as string;
  // The node accepted the MINT when its confirming block lists it for this MINT's buyer key.
  const accepted = result.broadcast.block.mints?.find((mint) => mint.txid === txid && mint.buyerPk === pending.buyerPk);
  if (!accepted) throw new Error('the regtest node did not accept the MINT');
  // The dev server's mine-to-end helper mines to the close of this MINT's window.
  const recorded = await regtestRequest('record-mint', { txid, shares: pending.shares, ownerId: pending.buyerPk,
    entitlementId: accepted.entitlementIds[0] });
  pendingMints.delete(draftId);
  regtestWallet.nextMintKeyIndex = pending.keyIndex + 1;
  regtestWallet.lastMintOwnerId = pending.buyerPk;
  regtestWallet.unclaimedMints.push(pending);
  regtestWallet.mintOwners.push(pending);
  return {
    ...(republishRegtestStatus() ?? result),
    mint: {
      txid,
      height: result.broadcast.height,
      shares: pending.shares,
      maxShares: recorded.mint?.maxShares ?? 0,
      acceptedByReplay: true,
      stateRoot: result.broadcast.stateRoot,
    },
  };
}
