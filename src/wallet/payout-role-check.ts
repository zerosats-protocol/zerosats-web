// Before a proof is generated, the validator's public preflight says whether a payout address may take a role:
// one payout script never serves both a registered referrer and an active node stake. The builders enforce the
// same rule when signing; this check only lets the page refuse early, with a plain reason.
import { useEffect, useState } from 'preact/hooks';
import { getWalletErrorMessageKey } from './error-message-key';
import { isNodeDataSource } from '../api/node-data-source';

export type PayoutRole = 'referrer' | 'stake';
export type PayoutRoleCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok' }
  | { state: 'refused'; code: string }
  // The status view could not be read or lacked the role lists: not a pass, the page waits and asks to retry.
  | { state: 'unchecked' };

export type PreflightResult = { ok: boolean | null; code: string | null; checked: boolean };

export function payoutRoleCheckFromResult(result: PreflightResult): PayoutRoleCheck {
  if (result.ok === true) return { state: 'ok' };
  if (result.ok === false && result.code) return { state: 'refused', code: result.code };
  return { state: 'unchecked' };
}

// Checks the address as it is typed, after a short pause; an empty address is idle.
export function usePayoutRoleCheck(address: string, role: PayoutRole, ownerId?: string): PayoutRoleCheck {
  const [check, setCheck] = useState<PayoutRoleCheck>({ state: 'idle' });
  useEffect(() => {
    // Demo builds have no nodes and no role lists; their simulated transactions are not checked.
    if (!isNodeDataSource) {
      setCheck({ state: 'ok' });
      return undefined;
    }
    if (!address.trim()) {
      setCheck({ state: 'idle' });
      return undefined;
    }
    let active = true;
    setCheck({ state: 'checking' });
    const timer = setTimeout(() => {
      // Loaded on first use: the status view reader and the validator stay out of the entry bundle.
      void import('./payout-role-preflight')
        .then(({ checkPayoutAddressRole }) => checkPayoutAddressRole({ address, role, ownerId }))
        .then((result) => {
          if (active) setCheck(result);
        })
        // A chunk that fails to load (a dropped connection, a new deploy) leaves the address unchecked, not pending.
        .catch(() => {
          if (active) setCheck({ state: 'unchecked' });
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [address, role, ownerId]);
  return check;
}

// The message key for a check that blocks the button, or null when the button may be used.
export function payoutRoleCheckMessageKey(check: PayoutRoleCheck): string | null {
  if (check.state === 'refused') return getWalletErrorMessageKey(check.code) ?? 'errors.payoutRoleRefused';
  if (check.state === 'unchecked') return getWalletErrorMessageKey('PAYOUT_ROLES_UNAVAILABLE') ?? null;
  return null;
}
