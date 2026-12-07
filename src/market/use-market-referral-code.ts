import { useEffect, useState } from 'preact/hooks';
import { ACTIVE_NETWORK } from '../node/network';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { getNodeWallet } from '../wallet/node-wallet';
import { subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { checkCurrentMarketReferralCode, getMarketReferralCodeStatus,
  type MarketReferralCheck } from './referral-code';

type Checked = MarketReferralCheck & { code: string; payerAddress: string; dataVersion: number };

function currentReferralWallet(): { payerAddress: string; buyerPk: string } {
  return { payerAddress: getNodeWallet()?.account.address ?? '', buyerPk: getActiveDerivedWallet()?.ownerPk ?? '' };
}

export function useMarketReferralCode(code: string, dataVersion: number): MarketReferralCheck {
  const [checked, setChecked] = useState<Checked | null>(null);
  const normalizedCode = code.trim();
  // The check needs both the payer address and the derived wallet; follow them instead of reading them once at render.
  const [wallet, setWallet] = useState(currentReferralWallet);
  useEffect(() => subscribeToCurrentWalletValue(currentReferralWallet, setWallet), []);
  const payerAddress = wallet.payerAddress;
  useEffect(() => {
    let active = true;
    // Even an empty or malformed code is checked: a payer address bound on chain ignores the typed code.
    const buyerPk = wallet.buyerPk;
    if (!buyerPk || !payerAddress) return () => { active = false; };
    void import('../wallet/node-tx-backend').then(({ nodeTxBackend }) => nodeTxBackend())
      .then((backend) => backend.statusView())
      .then((statusView) => checkCurrentMarketReferralCode({
        code: normalizedCode, network: ACTIVE_NETWORK, statusView, payerAddress, buyerPk,
      }))
      .then((result) => {
        if (active) setChecked({ ...result, code: normalizedCode, payerAddress, dataVersion });
      }).catch(() => {
        if (active) setChecked({ status: 'unverified', payoutScriptHex: '', code: normalizedCode,
          payerAddress, dataVersion });
      });
    return () => { active = false; };
  }, [normalizedCode, payerAddress, wallet.buyerPk, dataVersion]);
  const initial = getMarketReferralCodeStatus(normalizedCode, ACTIVE_NETWORK);
  if (checked?.code === normalizedCode && checked.payerAddress === payerAddress
    && checked.dataVersion === dataVersion) return checked;
  // Without a wallet there is no binding to look up, so the typed code decides.
  if (!payerAddress || !wallet.buyerPk) {
    return initial !== 'checking' ? { status: initial, payoutScriptHex: '' }
      : { status: 'unverified', payoutScriptHex: '' };
  }
  return { status: 'checking', payoutScriptHex: '' };
}
