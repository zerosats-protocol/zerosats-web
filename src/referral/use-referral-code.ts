import { useCallback, useEffect, useState } from 'preact/hooks';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import {
  clearPendingReferralCode,
  getPendingReferralCode,
  readReferralCodeFromUrl,
  removeReferralFromUrl,
  setPendingReferralCode,
} from './pending-referral-code';

export function useReferralCode(network: ZsatNetwork, onPrefill?: (code: string) => void) {
  const [code, setCode] = useState(() => getPendingReferralCode(network));
  // A code that came from a link or storage is applied quietly: when it turns out unusable the page buys without it.
  const [autofilled, setAutofilled] = useState(true);

  useEffect(() => {
    const urlCode = readReferralCodeFromUrl(new URL(location.href));
    if (urlCode === null) return;
    const withoutRef = removeReferralFromUrl(new URL(location.href));
    if (withoutRef !== null) history.replaceState(history.state, '', withoutRef);
    setAutofilled(true);
    setCode(urlCode);
    onPrefill?.(urlCode);
    if (urlCode.trim()) setPendingReferralCode(urlCode.trim(), network);
    else clearPendingReferralCode(network);
  }, [network]);

  const updateCode = useCallback((value: string) => {
    const normalizedCode = value.trim();
    setAutofilled(false);
    setCode(normalizedCode);
    if (normalizedCode) setPendingReferralCode(normalizedCode, network);
    else clearPendingReferralCode(network);
  }, [network]);

  return { code, updateCode, autofilled };
}
