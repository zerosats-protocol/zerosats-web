// Regtest VOUCHER_BUY built in the browser with buildVoucherBuy: allowed after the mint closes, 1 to
// MAX_VOUCHERS_PER_BUY vouchers per transaction, paid to the protocol voucher wallet.
import { MAX_VOUCHERS_PER_BUY } from 'zerosats-validator/consensus/params';
import { getRegtestSeedHex, republishRegtestStatus } from './regtest-client';
import { finalizeAndBroadcast, loadWalletContext, walletSigning, withoutAddress } from './regtest-browser-tx';
import { regtestWallet } from './regtest-wallet-state';
import { loadWalletBrowser } from './wallet-browser-loader';

type PendingVoucherBuy = { count: number; voucherKeyIndex: number; viewKeyIndex: number };

const pendingVoucherBuys = new Map<string, PendingVoucherBuy>();

export function parseVoucherCount(count: unknown): number {
  if (!Number.isSafeInteger(count) || (count as number) < 1 || (count as number) > MAX_VOUCHERS_PER_BUY) {
    throw new RangeError(`voucher count must be a whole number from 1 to ${MAX_VOUCHERS_PER_BUY}`);
  }
  return count as number;
}

export async function buildRegtestVoucherBuy(
  count: number,
  usedVoucherKeyIndexes: number[],
  usedViewKeyIndexes: number[],
) {
  const voucherCount = parseVoucherCount(count);
  const context = await loadWalletContext();
  const [funding, carrier] = context.fundingUtxos;
  const walletBrowser = await loadWalletBrowser();
  const draft: any = await walletBrowser.buildVoucherBuy({
    fundingUtxos: [withoutAddress(funding)],
    carrierFundingUtxo: withoutAddress(carrier),
    carrierSigningPubKeyHex: context.carrierSigningPubKeyHex,
    feeRateSatVb: context.feeRateSatVb,
    statusView: context.statusView,
    walletSeedHex: getRegtestSeedHex(),
    usedVoucherKeyIndexes,
    usedViewKeyIndexes,
    count: voucherCount,
  });
  const signing = walletSigning(draft);
  const pending = {
    count: voucherCount,
    voucherKeyIndex: draft.voucherKeyIndex as number,
    viewKeyIndex: draft.viewKeyIndex as number,
  };
  pendingVoucherBuys.set(signing.draftId, pending);
  return { ...signing, voucherKeyIndex: pending.voucherKeyIndex, viewKeyIndex: pending.viewKeyIndex };
}

export async function finalizeRegtestVoucherBuy(draftId: string, signedPsbts: string[]) {
  const pending = pendingVoucherBuys.get(draftId);
  if (!pending) throw new Error('unknown VOUCHER_BUY draft');
  const result = await finalizeAndBroadcast(signedPsbts);
  const { broadcast } = result;
  // An accepted VOUCHER_BUY appends exactly one note (the buyer's voucher note) and nothing else does here.
  if (broadcast.block.leaves.length !== 1) {
    throw new Error('VOUCHER_BUY replay did not add the voucher note');
  }
  pendingVoucherBuys.delete(draftId);
  regtestWallet.vouchersBought += pending.count;
  return {
    ...(republishRegtestStatus() ?? result),
    voucherBuy: {
      txid: broadcast.txids.at(-1) as string,
      height: broadcast.height,
      acceptedByReplay: true,
      stateRoot: broadcast.stateRoot,
      count: pending.count,
      voucherKeyIndex: pending.voucherKeyIndex,
      viewKeyIndex: pending.viewKeyIndex,
    },
  };
}
