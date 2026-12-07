import { useEffect, useState } from 'preact/hooks';
import { lazy, Suspense } from 'preact/compat';
import { PageFrame } from '../components/PageFrame';
import { VoucherTransferPanel } from '../components/VoucherTransferPanel';
import { TransferPanel } from '../components/TransferPanel';
import { isNodeDataSource } from '../api/node-data-source';
import { IS_DEMO_BUILD } from '../build-mode';
import { getClaimLedger, setDemoAvailableBalance } from '../wallet/claim-ledger';
import { getNodeWallet } from '../wallet/node-wallet';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { useNodeBalance } from '../wallet/use-node-balance';
import { BalanceScanState } from '../components/BalanceScanNotice';
import { WalletConnectPrompt } from '../components/WalletConnectPrompt';
import { subscribeToRegtest } from '../wallet/regtest-actions';
import type { RegtestStatus } from '../wallet/regtest-client';
import type { ZsatApi } from '../api/types';
import type { PageProps } from './page-types';
import { ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';

const RegtestWalletPage = lazy(() => import('./WalletPage')
  .then((module) => ({ default: module.WalletPage })));

function connectedAddress(): string {
  return getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '';
}

export function TransferPage({ api, dataVersion, locale, t, snapshot, stage, onNavigate, onTransaction }:
  PageProps & { api: ZsatApi; dataVersion: number }) {
  const [session, setSession] = useState(getWalletSession);
  const [address, setAddress] = useState(connectedAddress);
  const [recipient, setRecipient] = useState('');
  const [voucherTab, setVoucherTab] = useState(false);
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [demoAvailable, setDemoAvailable] = useState(() => getClaimLedger().available);
  const balanceRead = useNodeBalance(api, address, dataVersion);
  const { balance } = balanceRead;

  useEffect(() => subscribeToCurrentWalletValue(
    () => ({ session: getWalletSession(), address: connectedAddress() }),
    (current) => {
      setSession(current.session);
      setAddress(current.address);
    },
  ), []);
  useEffect(() => subscribeToRegtest(setRegtest), []);
  useEffect(() => setDemoAvailable(getClaimLedger().available), [dataVersion]);

  const availableZsat = balance?.availableZsat
    ?? (regtest?.connected ? BigInt(regtest.available) : demoAvailable);
  if (import.meta.env.DEV && regtest?.connected && !isNodeDataSource) {
    return <Suspense fallback={null}><RegtestWalletPage api={api} dataVersion={dataVersion}
      locale={locale} t={t} snapshot={snapshot} stage={stage} onNavigate={onNavigate}
      onTransaction={onTransaction} /></Suspense>;
  }
  return <PageFrame locale={locale} t={t} eyebrow={t('transfer.eyebrow')}
    title={t('transfer.title')} subtitle={t('transfer.subtitle')}>
    {!session ? <WalletConnectPrompt t={t} messageKey="transfer.connectPrompt" />
      : <>{IS_DEMO_BUILD && <button class="button button-quiet" onClick={() => {
        setDemoAvailableBalance(ZSAT_PER_SHARE);
        setDemoAvailable(getClaimLedger().available);
      }}>{t('wallet.demoAdd')}</button>}
      <BalanceScanState state={balanceRead} t={t} />
      <TransferConnectedContent api={api} dataVersion={dataVersion} locale={locale} t={t} stage={stage}
        snapshot={snapshot} onNavigate={onNavigate} onTransaction={onTransaction}
        availableZsat={availableZsat} recipient={recipient} onRecipientChange={setRecipient}
        voucherTab={voucherTab} onVoucherTabChange={setVoucherTab} regtestConnected={!!regtest?.connected} /></>}
  </PageFrame>;
}

export function TransferConnectedContent(props: PageProps & {
  api: ZsatApi;
  dataVersion: number;
  availableZsat: bigint;
  recipient: string;
  onRecipientChange: (recipient: string) => void;
  voucherTab: boolean;
  onVoucherTabChange: (open: boolean) => void;
  regtestConnected: boolean;
}) {
  const { api, dataVersion, locale, t, snapshot, onNavigate, onTransaction, availableZsat,
    recipient, onRecipientChange, voucherTab, onVoucherTabChange, regtestConnected } = props;
  return <>
      <div class="transfer-tabs" role="tablist" aria-label={t('transfer.title')}>
        <button role="tab" aria-selected={!voucherTab} onClick={() => onVoucherTabChange(false)}>
          {t('transfer.zsatTab')}
        </button>
        <button role="tab" aria-selected={voucherTab} onClick={() => onVoucherTabChange(true)}>
          {t('transfer.voucherTab')}
        </button>
      </div>
      {!voucherTab && <TransferPanel
        api={api} dataVersion={dataVersion} locale={locale} snapshot={snapshot}
        availableZsat={availableZsat} recipient={recipient} simulationEnabled={IS_DEMO_BUILD}
        regtestConnected={regtestConnected} t={t} onRecipientChange={onRecipientChange}
        onTransaction={onTransaction} onBuyVouchers={() => onNavigate('vouchers/buy')}
      />}
      {voucherTab && <>
        <button class="button button-quiet" onClick={() => onNavigate('vouchers/buy')}>
          {t('wallet.voucherBuyOpen')}
        </button>
        <VoucherTransferPanel api={api} dataVersion={dataVersion} locale={locale}
          simulationEnabled={IS_DEMO_BUILD} snapshot={snapshot} t={t}
          onTransaction={(summary) => onTransaction?.(summary)}
          onBuyVouchers={() => onNavigate('vouchers/buy')} />
      </>}
    </>;
}
