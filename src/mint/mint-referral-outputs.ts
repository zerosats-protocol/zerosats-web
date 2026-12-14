import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import type { TransactionOutput, TransactionSummary } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';

export function payoutAddress(scriptHex: string | null): string {
  try {
    return scriptHex ? scriptHexToBitcoinAddress(scriptHex, ACTIVE_NETWORK) : '';
  } catch {
    return scriptHex ?? '';
  }
}

// Twenty-fifth review L-4: a "btc-10pct" MINT that pays a referral sends P - r to the treasury and r to the
// referrer's payout address, so its confirmation lists both. summary.outputs keeps the treasury's P: it is the MINT
// payment the user confirmed, which requireConfirmedMintTerms compares the built MINT with.
export function shownTransactionOutputs(summary: TransactionSummary, referrerPurpose: string): TransactionOutput[] {
  const referral = summary.kind === 'mint' ? summary.mintReferral : undefined;
  const [treasury, ...rest] = summary.outputs;
  if (!referral?.paid || treasury === undefined || treasury.unit === 'ZSAT') return summary.outputs;
  const referralSats = BigInt(referral.referralSats);
  const address = payoutAddress(referral.payoutScriptHex);
  return [
    { ...treasury, amount: treasury.amount - referralSats },
    { destination: address, destinationKind: 'address', amount: referralSats, purpose: referrerPurpose },
    ...rest,
  ];
}
