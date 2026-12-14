import { useEffect, useState } from 'preact/hooks';
import { lazy, Suspense } from 'preact/compat';
import { getClaimLedger, setDemoAvailableBalance } from '../wallet/claim-ledger';
import { ATOMIC_PER_ZSAT, ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { getClaimBlocksRemaining, isClaimAvailable, selectClaimData } from '../wallet/claim-availability';
import { formatWalletBalance } from './wallet-balance-display';
import { WalletBalanceDisplay } from './WalletBalanceDisplay';
import { WalletActivity } from '../components/WalletActivity';
import {
  requestRegtestMineToEnd,
  requestRegtestStatus,
  subscribeToRegtest,
} from '../wallet/regtest-actions';
import type { RegtestStatus } from '../wallet/regtest-client';
import { PageFrame } from '../components/PageFrame';
import type { PageProps } from './page-types';
import type { ZsatApi } from '../api/types';
import { useNodeBalance } from '../wallet/use-node-balance';
import { Skeleton } from '../components/Skeleton';
import { NodeRefundNotes } from '../components/NodeRefundNotes';
import { WalletZsatAddress } from '../components/WalletZsatAddress';
import { VoucherTransferPanel } from '../components/VoucherTransferPanel';
import { IS_DEMO_BUILD } from '../build-mode';
import { isNodeDataSource } from '../api/node-data-source';
import { getWalletSession, setWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { TermExplanation } from '../components/TermExplanation';
import { RegtestTransferFlow } from './RegtestTransferFlow';
import { RegtestVoucherBuyFlow } from './RegtestVoucherBuyFlow';
import { getNodeWallet } from '../wallet/node-wallet';
import { UnrecognizedCommitmentWarning } from '../components/UnrecognizedCommitmentWarning';
import { WalletReconnectTrigger } from '../components/WalletReconnectTrigger';
const TransferPanel = lazy(() => import('../components/TransferPanel')
  .then((module) => ({ default: module.TransferPanel })));
export function WalletPage({ api, dataVersion, locale, t, stage, snapshot, onNavigate, onTransaction }:
  PageProps & { api: ZsatApi; dataVersion: number }) {
  const [visible, setVisible] = useState(false);
  const [ledger, setLedger] = useState(() => getClaimLedger());
  const [address, setAddress] = useState(() =>
    getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '');
  const [notice, setNotice] = useState('');
  const [recipient, setRecipient] = useState('');
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [regtestNotice, setRegtestNotice] = useState('');
  const [regtestBusy, setRegtestBusy] = useState(false);
  const [voucherTransferOpen, setVoucherTransferOpen] = useState(false);
  const { balance: nodeBalance, scanFailed: nodeScanFailed, nodesDisagree } = useNodeBalance(api, address,
    dataVersion);
  const balanceZsat = nodeBalance?.availableZsat
    ?? (regtest?.connected ? BigInt(regtest.available) : ledger.available);
  const pendingZsat = nodeBalance?.pendingZsat
    ?? selectClaimData(regtest, ledger.records).pendingAtomic / ATOMIC_PER_ZSAT;
  const displayBalance = formatWalletBalance(balanceZsat, nodeBalance?.availableAtomic, locale);
  const remainingBlocks = getClaimBlocksRemaining(snapshot, regtest);
  useEffect(() => {
    setLedger(getClaimLedger());
  }, [dataVersion]);
  useEffect(() => subscribeToCurrentWalletValue(
    () => getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '',
    (nextAddress) => {
      setAddress(nextAddress);
      setVisible(false);
    },
    setAddress,
  ), []);
  useEffect(() => {
    const unsubscribe = subscribeToRegtest(setRegtest);
    if (import.meta.env.DEV) {
      void requestRegtestStatus()
        .then((status) => {
          if (status.connected && status.address) {
            setAddress(status.address);
            if (!getWalletSession()) setWalletSession({ kind: 'regtest', bitcoinAddress: status.address });
          }
          if (status.secondAddress) setRecipient(status.secondAddress);
        })
        .catch((error) => setNotice((error as Error).message));
    }
    return unsubscribe;
  }, []);
  const advanceRegtest = async () => {
    setRegtestBusy(true);
    setRegtestNotice('');
    try {
      const result = await requestRegtestMineToEnd();
      setRegtest(result);
      setRegtestNotice(t('regtest.windowEnded', { height: result.height }));
    } catch (error) {
      setRegtestNotice((error as Error).message);
    } finally {
      setRegtestBusy(false);
    }
  };
  const addDemoBalance = () => {
    setDemoAvailableBalance(ZSAT_PER_SHARE);
    setLedger(getClaimLedger());
    setNotice(t('wallet.demoBalanceAdded'));
  };
  return <PageFrame
    locale={locale}
    t={t}
    eyebrow={t('wallet.eyebrow')}
    title={t('wallet.title')}
    subtitle={t('wallet.subtitle')}
  >
    <WalletReconnectTrigger onConnect={() => void import('../wallet/connect-wallet')
      .then(({ connectWallet }) => connectWallet({
        isDev: import.meta.env.DEV,
        isDemoBuild: IS_DEMO_BUILD,
        connectRegtest: () => import.meta.env.DEV
          ? import('../wallet/regtest-actions').then(({ requestRegtestConnect }) => requestRegtestConnect())
          : Promise.reject(new Error('Regtest connection is available only in development.')),
      }))
      .then((result) => {
        if (!result.ok && result.messageKey) setNotice(t(result.messageKey, result.values));
      })
      .catch(() => setNotice(t('wallet.connectFailed')))} />
    <section class="balance-card">
      <div class="balance-card-top">
        <span class="eyebrow-muted">{t('wallet.balance')}</span>
        <button
          class="visibility-toggle"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? t('wallet.hideBalance') : t('wallet.showBalance')}
        >
          {visible ? '◉' : '◎'}
          <span>{visible ? t('wallet.hideBalance') : t('wallet.showBalance')}</span>
        </button>
      </div>
      {isNodeDataSource && address && !nodeBalance && !nodeScanFailed && visible
        ? <div class="balance-value" data-testid="available-zsat-balance">
          <Skeleton width="8ch" height="1em" label={t('node.stakeAmountError.balanceUnavailable')} />
        </div>
        : <WalletBalanceDisplay visible={visible} displayBalance={displayBalance} />}
      <div class="balance-foot">
        <span>{t('wallet.available')}</span>
        <span>{visible ? t('wallet.notes') : '—'}</span>
      </div>
    </section>
    <Suspense fallback={null}>
      <TransferPanel
        api={api}
        dataVersion={dataVersion}
        locale={locale}
        snapshot={snapshot}
        availableZsat={balanceZsat}
        recipient={recipient}
        simulationEnabled={IS_DEMO_BUILD}
        regtestConnected={!!regtest?.connected}
        t={t}
        onRecipientChange={setRecipient}
        onTransaction={onTransaction}
        onBuyVouchers={() => onNavigate('vouchers/buy')}
      />
    </Suspense>
    <WalletActivity
      api={api}
      dataVersion={dataVersion}
      locale={locale}
      pendingZsat={pendingZsat}
      loading={isNodeDataSource && !!address && !nodeBalance && !nodeScanFailed}
      pendingAtomic={nodeBalance?.pendingAtomic}
      visible={visible}
      pendingVoucherCount={nodeBalance?.pendingVoucherCount}
      remainingBlocks={remainingBlocks}
      claimReady={stage !== 'mint' || isClaimAvailable(stage, regtest)}
      t={t}
      onNavigate={onNavigate}
      onTransferVouchers={() => setVoucherTransferOpen((open) => !open)}
    />
    {voucherTransferOpen && <VoucherTransferPanel
      api={api}
      dataVersion={dataVersion}
      locale={locale}
      simulationEnabled={IS_DEMO_BUILD}
      snapshot={snapshot}
      t={t}
      onTransaction={(summary) => onTransaction?.(summary)}
      onBuyVouchers={() => onNavigate('vouchers/buy')}
    />}
    <div class="wallet-controls">
      <WalletZsatAddress t={t} />
      {IS_DEMO_BUILD && <button
        class="button button-quiet"
        onClick={addDemoBalance}
      >
        {t('wallet.demoAdd')}
      </button>}
    </div>
    {notice && <p class="inline-result" role="status">{notice}</p>}
    <UnrecognizedCommitmentWarning scanFailed={nodeScanFailed} nodesDisagree={nodesDisagree}
      count={nodeBalance?.unrecognizedCommitmentCount ?? 0} translate={t} />
    <NodeRefundNotes balance={nodeBalance} locale={locale} t={t} />
    <p class="demo-note">{t('wallet.sameAddress')}</p>
    {import.meta.env.DEV && regtest?.mint && <section class="form-card regtest-card">
      <h2>{t('regtest.title')}</h2>
      <p>{t('regtest.height', { height: regtest.height })}</p>
      <p>{t('regtest.saleProgress', {
        start: regtest.mintStartHeight === null ? '—' : regtest.mintStartHeight,
        end: regtest.mintEndHeight ?? 0,
      })}</p>
      {!regtest.mintEnded && <button
        class="button button-quiet button-wide"
        disabled={regtestBusy}
        onClick={advanceRegtest}
      >
        {regtestBusy ? t('regtest.working') : t('regtest.mineToEnd')}
      </button>}
      {regtest.mintEnded && <p>{t('regtest.windowEnded', { height: regtest.height })}</p>}
    </section>}
    {regtestNotice && <p class="inline-result" role="status">{regtestNotice}</p>}
    {import.meta.env.DEV && regtest?.connected && regtest.available > 0 && regtest.ownerId && <RegtestTransferFlow
      locale={locale} t={t} ownerPk={regtest.ownerId} onStatus={setRegtest}
    />}
    {import.meta.env.DEV && regtest?.connected && regtest.mintEnded && regtest.ownerId && <RegtestVoucherBuyFlow
      locale={locale} t={t} ownerPk={regtest.ownerId} onStatus={setRegtest}
    />}
    <p class="term-help">
      <TermExplanation term="note" locale={locale} t={t} />{' '}
      <TermExplanation term="privacyVoucher" locale={locale} t={t} />{' '}
      <TermExplanation term="satPerVb" locale={locale} t={t} />
    </p>
    {!isNodeDataSource && <p class="privacy-note">
      <span>⌑</span>
      {t('wallet.privacy')}
    </p>}
  </PageFrame>;
}
