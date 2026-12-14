import { useEffect, useRef, useState } from 'preact/hooks';
import { mintParameters } from '../node/network-params';
import { MAX_CLAIM_RECORDS } from 'zerosats-validator/consensus/params';
import type { ApiClaimRecord, ZsatApi } from '../api/types';
import { completeDemoClaim, getClaimLedger } from '../wallet/claim-ledger';
import {
  requestRegtestStatus,
  subscribeToRegtest,
} from '../wallet/regtest-actions';
import { compareRegtestMintBuyerPk } from '../wallet/regtest-client';
import type { RegtestStatus } from '../wallet/regtest-client';
import { ClaimLogo } from '../components/ClaimLogo';
import { PageFrame } from '../components/PageFrame';
import { LineTailText } from '../components/LineTailText';
import type { PageProps, Translator } from './page-types';
import { NetworkFee } from '../components/NetworkFee';
import { estimateNetworkFee } from '../fees/network-fee';
import { sumAtomicZsat } from '../market/atomic-zsat';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { formatSats } from '../market/format-sats';
import { isClaimAvailable, selectClaimData } from '../wallet/claim-availability';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { copyText } from '../format/copy-text';
import { IS_DEMO_BUILD } from '../build-mode';
import { isNodeDataSource } from '../api/node-data-source';
import { recordsReadFailureKey } from '../wallet/nodes-disagreement';
import { createClaimTransactionOutput } from '../api/transaction-output-builders';
import { LogoMark } from '../components/LogoMark';
import { Skeleton } from '../components/Skeleton';
import { TermExplanation } from '../components/TermExplanation';
import { RegtestClaimFlow } from './RegtestClaimFlow';
import { WalletConnectPrompt, useWalletNeeded } from '../components/WalletConnectPrompt';
import { reconcileClaimSelection, selectClaimBatches } from '../wallet/claim-batches';

export function reconcileClaimSelectionAfterRefresh(
  lastSuccessfulRecordIds: readonly string[],
  pendingRecordIds: readonly string[],
  selectedIds: readonly string[],
): string[] {
  return reconcileClaimSelection(lastSuccessfulRecordIds, pendingRecordIds, selectedIds);
}

export function ClaimPage({ api, dataVersion, locale, t, stage, onNavigate, snapshot, onTransaction }:
  PageProps & { api: ZsatApi; dataVersion: number }) {
  const [records, setRecords] = useState<ApiClaimRecord[]>(() => getClaimLedger().records);
  const lastSuccessfulRecordIds = useRef(records.map((record) => record.id));
  const [selectedIds, setSelectedIds] = useState<string[]>(() => getClaimLedger().records.map((record) => record.id));
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [claimedAmount, setClaimedAmount] = useState(0n);
  const [mintKeyWarning, setMintKeyWarning] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [regtestClaimNotice, setRegtestClaimNotice] = useState('');
  const [recordsUnavailable, setRecordsUnavailable] = useState<string | null>(null);
  const walletNeeded = useWalletNeeded();
  const [recordsLoading, setRecordsLoading] = useState(true);
  const stepNumbers = [1, 2, 3, 4];
  const regtestActive = !!regtest?.connected;
  const remainingBlocks = snapshot.mintCloseHeight === null
    ? null
    : Math.max(0, snapshot.mintCloseHeight - snapshot.height);
  const claimOpen = isClaimAvailable(stage, regtest);
  const claimData = selectClaimData(regtest, records);
  const visibleRecords = claimData.records;
  const pendingAtomic = claimData.pendingAtomic;
  const claimBatches = selectClaimBatches(
    visibleRecords,
    regtestActive ? visibleRecords.map((record) => record.id) : selectedIds,
  );
  const batchRecords = claimBatches[0] ?? [];
  const batchRecordIds = batchRecords.map((record) => record.id);
  const batchAtomic = sumAtomicZsat(batchRecords);
  const recordCount = batchRecords.length;
  const networkFeeSats = recordCount > 0
    ? estimateNetworkFee('CLAIM', { recordCount }, snapshot.feeRateSatPerVb)
    : null;

  useEffect(() => {
    if (walletNeeded) {
      setRecords([]);
      setRecordsUnavailable(null);
      setRecordsLoading(false);
      return undefined;
    }
    let active = true;
    setRecordsLoading(true);
    void api.getPendingClaimRecords().then((pendingRecords) => {
      if (!active) return;
      setRecordsLoading(false);
      setRecords(pendingRecords);
      setSelectedIds((current) => reconcileClaimSelectionAfterRefresh(
        lastSuccessfulRecordIds.current, pendingRecords.map((record) => record.id), current,
      ));
      lastSuccessfulRecordIds.current = pendingRecords.map((record) => record.id);
      setRecordsUnavailable(null);
    }).catch((error: unknown) => {
      if (!active) return;
      setRecordsLoading(false);
      setRecords([]);
      setRecordsUnavailable(recordsReadFailureKey(error));
    });
    return () => { active = false; };
  }, [api, dataVersion, walletNeeded]);

  useEffect(() => {
    const unsubscribe = subscribeToRegtest(setRegtest);
    if (import.meta.env.DEV) {
      void requestRegtestStatus().catch(() => setRegtest(null));
    }
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!regtest?.connected || !regtest.ownerId || !regtest.mint) return;
    // A comparison for an earlier ownerId can finish after the current one; only the current one may set the text.
    let active = true;
    void compareRegtestMintBuyerPk(regtest.ownerId).then((comparison) => {
      if (!active || !comparison) return;
      setMintKeyWarning(comparison.matches ? t('claim.mintKeyVerified') : t('claim.mintKeyMismatch'));
    }).catch(() => {
      if (active) setMintKeyWarning(t('claim.mintKeyCheckFailed'));
    });
    return () => { active = false; };
  }, [regtest?.connected, regtest?.ownerId, regtest?.mint?.txid]);

  const toggleRecord = (recordId: string) => {
    setSelectedIds((current) => current.includes(recordId)
      ? current.filter((selectedId) => selectedId !== recordId)
      : [...current, recordId]);
  };

  const startClaim = () => {
    if (!claimOpen || recordCount === 0 || networkFeeSats === null) return;
    if ((!IS_DEMO_BUILD && !isNodeDataSource) || regtestActive) return;
    setGenerating(true);
    window.setTimeout(() => {
      onTransaction?.({
        kind: 'claim',
        outputs: [createClaimTransactionOutput(
          t('transaction.destinationWallet'),
          batchAtomic,
          t('transaction.purposeClaim'),
        )],
        networkFeeSats,
        burnSats: 0n,
        claimRecordIds: batchRecordIds,
        claimAmountAtomic: batchAtomic,
      }, () => {
        // Nodes mode: the next scan of the chain shows the claimed note.
        if (isNodeDataSource) return;
        const result = completeDemoClaim(stage, batchRecordIds);
        setRecords(getClaimLedger().records);
        setSelectedIds((current) => current.filter((id) => !batchRecordIds.includes(id)));
        setClaimedAmount((current) => current + result.claimed);
      });
      setGenerating(false);
    }, 1_800);
  };

  const copyShareText = async () => {
    const text = `${t('claim.shareHeadline', {
      amount: formatSats(claimedAmount, locale),
    })} — ${t('claim.shareBody')}`;
    setCopied(await copyText(text));
  };

  return <PageFrame
    locale={locale}
    t={t}
    eyebrow={t('claim.eyebrow')}
    title={t('claim.title')}
    subtitle={t('claim.subtitle')}
  >
    {walletNeeded && <WalletConnectPrompt t={t} messageKey="claim.connectToSee" />}
    {mintKeyWarning && <p class="inline-result" role="status">{mintKeyWarning}</p>}
    {recordsUnavailable && <p class="inline-result" role="status">{t(recordsUnavailable)}</p>}
    <section class="claim-lesson">
      <h2>{t('claim.lessonTitle')}</h2>
      <ol class="claim-steps">
        {stepNumbers.map((step) => <ClaimLessonStep key={step} step={step} locale={locale} t={t} />)}
      </ol>
      <p class="term-help"><TermExplanation term="replay" locale={locale} t={t} /></p>
    </section>
    <section class="claim-state-card">
      <div class="claim-state-head">
        <span class="eyebrow-muted">{t('claim.pendingLabel')}</span>
        <span class="claim-state-tag">
          {t('claim.recordsLabel')}: {visibleRecords.length.toLocaleString(locale)}
        </span>
      </div>
      {recordsLoading
        ? <Skeleton width="12ch" height="1em" label={t('common.loading')} />
        : visibleRecords.length > 0
        ? <ul class="claim-record-list">
        {visibleRecords.map((record) => <li key={record.id}>
            <label>
              <input
                type="checkbox"
                checked={regtestActive || selectedIds.includes(record.id)}
                onChange={() => toggleRecord(record.id)}
              />
              <span
                class="sensitive-identifier"
                title={record.id}
                aria-label={t('claim.recordLabel', { id: record.id })}
              >{formatSensitiveIdentifier(record.id)}</span>
            </label>
            <strong>{formatAtomicZsat(record.amountAtomic.toString(), undefined, locale)} ZSAT</strong>
          </li>)}
        </ul>
        : <p>{t('claim.noRecords')}</p>}
      <strong class="claim-amount">
        {formatAtomicZsat(pendingAtomic.toString(), undefined, locale)}{' '}<small>ZSAT</small>
      </strong>
      {!claimOpen && <p class="claim-locked-note">
        {remainingBlocks !== null && t('claim.blocksRemaining', { blocks: remainingBlocks.toLocaleString(locale) })}
      </p>}
      {claimOpen && <p>{t('claim.ready')}</p>}
      {claimBatches.length > 1 && <p class="demo-note">
        {t('claim.batches', {
          count: claimBatches.length,
          limit: MAX_CLAIM_RECORDS,
        })}
      </p>}
      {recordCount > 0 && <div class="market-fees">
        <span>{t('fees.networkFee')}</span>
        <NetworkFee snapshot={snapshot} t={t} locale={locale} type="CLAIM" params={{ recordCount }} />
      </div>}
      {import.meta.env.DEV && pendingAtomic > 0n && claimOpen && regtestActive && <RegtestClaimFlow
        locale={locale} t={t} onStatus={setRegtest} onConfirmed={setRegtestClaimNotice}
      />}
      {import.meta.env.DEV && regtestClaimNotice && <p class="inline-result" role="status">{regtestClaimNotice}</p>}
      {pendingAtomic > 0n && claimOpen && !regtestActive && <button
        class="button button-primary button-wide"
        onClick={startClaim}
        disabled={recordCount === 0 || networkFeeSats === null
          || !(IS_DEMO_BUILD || isNodeDataSource) || generating}
      >
        {isNodeDataSource
          ? t('claim.signAndSend')
          : IS_DEMO_BUILD ? t('claim.action') : t('claim.productionUnavailable')}
        <span aria-hidden="true">↗</span>
      </button>}
      {!claimOpen && <p class="demo-note">{t('claim.locked')}</p>}
      {claimOpen && visibleRecords.length > 0 && recordCount === 0 && <p class="demo-note">
        {t('claim.selectRecord')}
      </p>}
      {!regtestActive && !IS_DEMO_BUILD && !isNodeDataSource && <p class="demo-note">
        {t('claim.productionUnavailable')}
      </p>}
      {recordCount > 0 && networkFeeSats === null && <p class="inline-result" role="status">
        {t('fees.estimateUnavailable')}
      </p>}
      {!regtestActive && !isNodeDataSource && <p class="demo-note">{t('claim.demoNotice')}</p>}
    </section>
    {claimedAmount > 0n && !regtestActive && <section
      class="share-card"
      aria-label={t('claim.shareEyebrow')}
    >
      <div class="share-card-head">
        <ClaimLogo />
        <span>{t('claim.shareEyebrow')}</span>
      </div>
      <h2>{t('claim.shareHeadline', { amount: formatSats(claimedAmount, locale) })}</h2>
      <p><LineTailText text={t('claim.shareBody')} locale={locale} /></p>
      <div class="share-card-footer">ZEROSATS <span>·</span> ZSAT</div>
      <p class="share-created" role="status">{t('claim.shareCreated')}</p>
      <button class="button button-quiet" onClick={copyShareText}>
        {copied ? t('claim.copied') : t('claim.shareAction')}
      </button>
    </section>}
    <nav class="claim-back" aria-label={t('claim.breadcrumb')}>
      <button class="text-link" onClick={() => onNavigate('transfer')}>{t('claim.nextTransfer')}</button>
    </nav>
    {generating && <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('claim.generating')}
    >
      <div class="proof-dialog">
        <span class="proof-mark"><LogoMark size={45} /></span>
        <h2>{t('claim.generating')}</h2>
        <p><LineTailText text={t('claim.generatingBody')} locale={locale} /></p>
      </div>
    </div>}
  </PageFrame>;
}

function ClaimLessonStep(props: { step: number; locale: string; t: Translator }) {
  const { step, locale, t } = props;
  return <li>
    <span class="claim-step-number">{String(step).padStart(2, '0')}</span>
    <div>
      <h3>{t(`claim.step${step}Title`)}</h3>
      <p><LineTailText locale={locale}
        text={t(`claim.step${step}Body`, { blocks: mintParameters().durationBlocks.toLocaleString(locale) })} /></p>
    </div>
  </li>;
}
