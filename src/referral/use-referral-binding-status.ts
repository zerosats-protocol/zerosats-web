import { useEffect, useState } from 'preact/hooks';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { getNodeClient } from '../api/node-data-source';
import { checkReferralBinding, type ReferralBindingResult } from './referral-binding';

type CheckedBinding = { code: string; address: string; status: ReferralBindingResult };

export function effectiveReferralBindingStatus(
  checked: CheckedBinding | null,
  code: string,
  address: string,
): ReferralBindingResult {
  return checked?.code === code && checked.address === address ? checked.status : 'unknown';
}

export function useReferralBindingStatus(code: string, walletAddress: string, network: ZsatNetwork) {
  const [checked, setChecked] = useState<CheckedBinding | null>(null);
  useEffect(() => {
    let active = true;
    const normalizedCode = code.trim();
    if (!normalizedCode || !walletAddress) {
      setChecked(null);
      return () => { active = false; };
    }
    setChecked(null);
    void getNodeClient().then((client) => client.statusViewRaw()).then(async (view) => {
      const result = await checkReferralBinding(walletAddress, normalizedCode, view.referralBindings, network);
      if (active) setChecked({ code: normalizedCode, address: walletAddress, status: result });
    }).catch(() => {
      if (active) setChecked(null);
    });
    return () => { active = false; };
  }, [code, walletAddress, network]);
  return effectiveReferralBindingStatus(checked, code.trim(), walletAddress);
}
