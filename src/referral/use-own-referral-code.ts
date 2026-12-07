import { useEffect, useState } from 'preact/hooks';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { isNodeDataSource } from '../api/node-data-source';
import { isOwnReferralCode } from './referral-code';

export function useOwnReferralCode(code: string, network: ZsatNetwork) {
  const [isOwn, setIsOwn] = useState(false);
  useEffect(() => {
    let active = true;
    setIsOwn(false);
    if (!isNodeDataSource || !code.trim()) return () => { active = false; };
    void import('./load-own-referral-code')
      .then(({ loadOwnReferralCode }) => loadOwnReferralCode(network))
      .then((selected) => {
      if (active) setIsOwn(isOwnReferralCode(code, selected?.ownerPk ?? null, network));
    }).catch(() => {
      if (active) setIsOwn(false);
    });
    return () => { active = false; };
  }, [code, network]);
  return isOwn;
}
