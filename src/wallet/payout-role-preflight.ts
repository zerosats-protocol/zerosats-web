// Runs the validator's payout role preflight against the agreed status view (see payout-role-check.ts).
import { ACTIVE_NETWORK } from '../node/network';
import { stakePayoutScriptHex } from './stake-address';
import { loadWalletBrowser } from './wallet-browser-loader';
import { nodeTxBackend } from './node-tx-backend';
import {
  payoutRoleCheckFromResult, type PayoutRole, type PayoutRoleCheck, type PreflightResult,
} from './payout-role-check';

export async function checkPayoutAddressRole(input: {
  address: string;
  role: PayoutRole;
  ownerId?: string;
}): Promise<PayoutRoleCheck> {
  let scriptHex: string;
  try {
    scriptHex = stakePayoutScriptHex(input.address.trim(), ACTIVE_NETWORK).toLowerCase();
  } catch {
    return { state: 'refused', code: 'INVALID_PAYOUT_SCRIPT' };
  }
  try {
    const [backend, walletBrowser] = await Promise.all([nodeTxBackend(), loadWalletBrowser()]);
    const statusView = await backend.statusView();
    // A referrer check needs the owner: without it a payout change could not be told from a first registration.
    if (input.role === 'referrer' && !input.ownerId) return { state: 'unchecked' };
    const result = (input.role === 'referrer'
      ? walletBrowser.checkPayoutScriptRole({ statusView, scriptHex, role: 'referrer', ownerId: input.ownerId! })
      : walletBrowser.checkPayoutScriptRole({ statusView, scriptHex, role: 'stake' })) as PreflightResult;
    return payoutRoleCheckFromResult(result);
  } catch {
    return { state: 'unchecked' };
  }
}

