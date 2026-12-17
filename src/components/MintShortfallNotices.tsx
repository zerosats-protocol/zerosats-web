import { useEffect, useState } from 'preact/hooks';
import type { Locale } from '../i18n';
import { isNodeDataSource } from '../api/node-data-source';
import type { Translator } from '../pages/page-types';
import { MINT_SHORTFALL_EVENT, type MintReferralRecord } from '../wallet/mint-referral-records';
import { getNodeWallet } from '../wallet/node-wallet';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
import { MintReferralShortfall } from './MintReferralShortfall';

const connectedAddress = () => getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '';

// On the mint page and in the wallet panel, which every page has: this wallet's MINTs whose referral did not hold when
// they confirmed. The status of the MINT itself says so only while its page stays open, so each stays here until the
// user closes it.
export function MintShortfallNotices({ dataVersion, locale, t }: { dataVersion: number; locale: Locale;
  t: Translator }) {
  const [walletAddress, setWalletAddress] = useState(connectedAddress);
  const [records, setRecords] = useState<readonly MintReferralRecord[]>([]);
  const load = (active: () => boolean) => void import('../wallet/mint-shortfalls')
    .then(({ readMintShortfalls }) => readMintShortfalls())
    .then((found) => { if (active()) setRecords(found); }, () => undefined);
  useEffect(() => subscribeToCurrentWalletValue(connectedAddress, setWalletAddress), []);
  // Another wallet's notices go at once; a new block keeps them on screen while they are read again.
  useEffect(() => setRecords([]), [walletAddress]);
  useEffect(() => {
    if (!isNodeDataSource || !walletAddress) return undefined;
    let active = true;
    const refresh = () => load(() => active);
    refresh();
    window.addEventListener(MINT_SHORTFALL_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(MINT_SHORTFALL_EVENT, refresh);
    };
  }, [walletAddress, dataVersion]);
  return <>{records.map((record) => record.shortfall && <div class="mint-shortfall" key={record.id}>
    <MintReferralShortfall shortfall={record.shortfall} locale={locale} t={t} />
    {record.txid && <CopyableSensitiveIdentifier value={record.txid} t={t} />}
    <button class="button button-quiet" type="button" onClick={() => {
      setRecords((shown) => shown.filter(({ id }) => id !== record.id));
      void import('../wallet/mint-shortfalls').then(({ closeMintShortfall }) => closeMintShortfall(record.id));
    }}>{t('common.close')}</button>
  </div>)}</>;
}
