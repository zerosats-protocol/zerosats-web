// The MINTs of the connected wallet that confirmed without their referral, for the mint page and the wallet panel.
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { ACTIVE_NETWORK } from '../node/network';
import { getActiveDerivedWallet } from './derived-wallet-state';
import { changeMintReferralRecord, readMintReferralRecords, type MintReferralRecord } from './mint-referral-records';
import { settleMintReferralRecords } from './mint-referral-result';

function walletOfPage() {
  const ownerPk = getActiveDerivedWallet()?.ownerPk;
  return ownerPk ? { network: ACTIVE_NETWORK, ownerPk } : null;
}

export async function readMintShortfalls(): Promise<MintReferralRecord[]> {
  const wallet = walletOfPage();
  if (!wallet) return [];
  if ((await readMintReferralRecords(wallet)).some(({ shortfall }) => !shortfall)) {
    await settleMintReferralRecords(wallet, (await readNodeWalletCursor()).entitlements);
  }
  return (await readMintReferralRecords(wallet)).filter(({ shortfall }) => shortfall !== undefined);
}

export async function closeMintShortfall(id: string): Promise<void> {
  const wallet = walletOfPage();
  if (wallet) await changeMintReferralRecord(wallet, id, null);
}
