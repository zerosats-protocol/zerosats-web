import {
  BUYER_FIXED_FEE_SATS, ATOMIC_PER_ZSAT, STATUS_DIGEST_INTERVAL_BLOCKS,
} from 'zerosats-validator/consensus/params';
import { PageFrame } from '../components/PageFrame';
import { LineTailText } from '../components/LineTailText';
import { CopyTextButton } from '../components/CopyTextButton';
import { CopyableSensitiveIdentifier } from '../components/CopyableSensitiveIdentifier';
import { WalletConnectPrompt } from '../components/WalletConnectPrompt';
import { NodePayoutAddressField, useStakePayoutRole } from '../components/NodePayoutAddressField';
import { NodeStakeStatus } from '../components/NodeStakeStatus';
import { FindStakeByTxid } from '../components/FindStakeByTxid';
import { useUnstakeDelay } from '../node/unstake-delay';
import { atomicZsat } from '../market/atomic-zsat';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { formatSats } from '../market/format-sats';
import type { PageProps } from './page-types';
import { blocksUntilNextDigest } from './referral-math';
import { PremarketGate } from '../components/PremarketGate';
import { getMarketOpeningProgress } from '../node/phase';
import { isNodeDataSource } from '../api/node-data-source';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { ACTIVE_NETWORK } from '../node/network';
import { marketParameters } from '../node/network-params';
import { useMinimumStake } from '../node/minimum-stake';
import { isQuietStakeAmountError, parseStakeAmountAtomic, stakeAmountError } from '../wallet/stake-amount';
import { useNodeBalance } from '../wallet/use-node-balance';
import { BalanceReadFailure } from '../components/BalanceReadFailure';
import { Skeleton } from '../components/Skeleton';
import type { ZsatApi } from '../api/types';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { unstakeStatus } from '../wallet/own-stakes';
import { useOwnStakes } from './use-own-stakes';
import { canStakeWithNodePublicKey, normalizeNodePublicKey } from '../wallet/stake-node-public-key';
import { getWalletErrorMessageKey } from '../wallet/error-message-key';
import { normalizeUnstakeSignature, unstakeCliErrorCode, verifyUnstakeSignature } from '../wallet/unstake-signature';
import {
  initialPayoutAddress, nextPayoutAddress, nodePublicKeyErrorVisible, showUnstakeCard,
  stakeAmountHelp, subscribePayoutAddress, unstakeReturnOutputs,
} from './node-page-form';

export function nodeSubtitleKey(nodesMode: boolean): string {
  return nodesMode ? 'node.subtitleNodes' : 'node.subtitle';
}

export function NodePage({ api, locale, t, snapshot, stage, nodeSyncing, onTransaction, dataVersion }:
PageProps & { api: ZsatApi; dataVersion: number }) {
  const minimumStake = useMinimumStake(api, dataVersion);
  const [unstakeDetailsOpen, setUnstakeDetailsOpen] = useState(false);
  const unstakeDelay = useUnstakeDelay(locale, unstakeDetailsOpen);
  const [walletAddress, setWalletAddress] = useState(initialPayoutAddress);
  const [payoutAddress, setPayoutAddress] = useState(initialPayoutAddress);
  const payoutEdited = useRef(false);
  const [payoutEditing, setPayoutEditing] = useState(false);
  const clearPayoutDefault = useCallback(() => {
    setPayoutEditing(true);
    setPayoutAddress('');
  }, []);
  const payoutRole = useStakePayoutRole({ payoutAddress, edited: payoutEdited.current, onClear: clearPayoutDefault });
  const [stakeAmountText, setStakeAmountText] = useState('');
  useEffect(() => { // Prefilled with the minimum once the nodes' rule version gives it.
    if (typeof minimumStake === 'bigint') setStakeAmountText((text) => text || String(minimumStake / ATOMIC_PER_ZSAT));
  }, [minimumStake]);
  const balanceRead = useNodeBalance(api, walletAddress, dataVersion);
  const nodeBalance = balanceRead.balance;
  const [nodePublicKey, setNodePublicKey] = useState('');
  const [unstakeSignature, setUnstakeSignature] = useState('');
  const [signatureValid, setSignatureValid] = useState(false);
  useEffect(() => subscribePayoutAddress((connected) => {
    setWalletAddress(connected);
    setPayoutAddress((current) => nextPayoutAddress(current, connected, payoutEdited.current));
  }), []);
  const { activeStake, ownStakeCount, ownStakeAtomic, findByTxid } = useOwnStakes({ dataVersion,
    height: snapshot.height, walletAddress });
  useEffect(() => {
    let active = true;
    setSignatureValid(false);
    if (!activeStake || unstakeCliErrorCode(unstakeSignature)) return;
    void verifyUnstakeSignature(activeStake.stakeTxid, unstakeSignature, activeStake.nodeSignPk)
      .then(() => { if (active) setSignatureValid(true); })
      .catch(() => { if (active) setSignatureValid(false); });
    return () => { active = false; };
  }, [activeStake, unstakeSignature]);
  const node = snapshot.node;
  const stakeZsat = formatAtomicZsat(node.stakedAtomic);
  const ownStakeZsat = isNodeDataSource
    ? ownStakeAtomic === null ? '—' : formatAtomicZsat(ownStakeAtomic)
    : stakeZsat;
  const minimumStakeZsat = typeof minimumStake === 'bigint' ? formatAtomicZsat(minimumStake.toString())
    : minimumStake === null ? t('node.minimumStakeUnknown') : '—';
  const remainingBlocks = blocksUntilNextDigest(snapshot.height, STATUS_DIGEST_INTERVAL_BLOCKS);
  const stakeReached = typeof minimumStake === 'bigint' && BigInt(node.stakedAtomic) >= minimumStake;
  const amountError = stakeAmountError(stakeAmountText, nodeBalance?.availableAtomic, minimumStake);
  const shownAmountError = isQuietStakeAmountError(amountError) ? null : amountError;
  const stakeAmountAtomic = parseStakeAmountAtomic(stakeAmountText);
  const openingGate = getMarketOpeningProgress(snapshot);
  const currentUnstakeStatus = activeStake ? unstakeStatus(activeStake, snapshot.height) : null;
  const availableZsat = nodeBalance?.availableAtomic === undefined
    ? null : formatAtomicZsat(nodeBalance.availableAtomic.toString());
  const unstakeCommand = activeStake
    ? `node e2e1/node-api/node-sign-key.mjs unstake --in <key file> --stake-txid ${activeStake.stakeTxid}` : '';
  let normalizedNodePublicKey = '';
  let nodePublicKeyError: string | null = null;
  try {
    normalizedNodePublicKey = normalizeNodePublicKey(nodePublicKey);
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : '';
    nodePublicKeyError = code ? getWalletErrorMessageKey(code) ?? null : null;
  }
  const stakeFields = <>
    <div class="node-field">
      <label class="field-label" for="stake-amount">{t('node.stakeAmount')}</label>
      <div class="amount-field">
        <input id="stake-amount" inputMode="decimal" value={stakeAmountText}
          aria-invalid={shownAmountError ? 'true' : 'false'}
          aria-describedby={shownAmountError ? 'stake-amount-error' : undefined}
          onInput={(event) => setStakeAmountText(event.currentTarget.value)} />
        <span>ZSAT</span>
      </div>
      {shownAmountError
        ? <p id="stake-amount-error" role="alert">{t(`node.stakeAmountError.${shownAmountError}`, {
          minimum: minimumStakeZsat,
        })}</p>
        : <p>{availableZsat === null && walletAddress && balanceRead.loading
          ? <Skeleton width="18ch" height="1em" label={stakeAmountHelp(minimumStakeZsat, null, t)} />
          : stakeAmountHelp(minimumStakeZsat, availableZsat, t)}</p>}
      {walletAddress && <BalanceReadFailure state={balanceRead} t={t} />}
      {isNodeDataSource && !walletAddress && <WalletConnectPrompt t={t} messageKey="node.connectToStake" />}
    </div>
    <div class="node-field">
      <label class="field-label" for="stake-node-public-key">{t('node.nodePublicKey')}</label>
      <input class="text-field mono" id="stake-node-public-key" value={nodePublicKey} required
        aria-invalid={nodePublicKeyErrorVisible(nodePublicKey, nodePublicKeyError) ? 'true' : 'false'}
        onInput={(event) => setNodePublicKey(event.currentTarget.value)} />
      {nodePublicKeyErrorVisible(nodePublicKey, nodePublicKeyError)
        ? <p role="alert">{t(nodePublicKeyError!)}</p>
        : <p>{t('node.nodePublicKeyHelp')}</p>}
    </div>
    <NodePayoutAddressField payoutAddress={payoutAddress} editing={payoutEditing} roleCheck={payoutRole}
      locale={locale} t={t} onEdit={() => setPayoutEditing(true)} onInput={(address) => {
        payoutEdited.current = true;
        setPayoutAddress(address);
      }} />
    <button class="button button-primary button-wide" disabled={!onTransaction || !getActiveDerivedWallet()
      || amountError !== null || !canStakeWithNodePublicKey(nodePublicKey)
      || payoutRole.state !== 'ok'} onClick={() => {
      if (stakeAmountAtomic === null || amountError !== null) return;
      onTransaction?.({
        kind: 'stake',
        outputs: [{ destination: payoutAddress, destinationKind: 'address',
          amount: atomicZsat(stakeAmountAtomic),
          unit: 'ZSAT', purpose: t('node.stake') }], stakePayoutAddress: payoutAddress,
        stakeNodePublicKey: normalizedNodePublicKey,
        networkFeeSats: null,
        burnSats: 0n,
      });
    }}>{t('node.stake')}</button>
    <p class="node-key-backup">{t('node.nodeKeyBackup')}</p>
  </>;

  return <PageFrame
    locale={locale}
    t={t}
    eyebrow={t('nav.node')}
    title={t('node.title')}
    subtitle={t(nodeSubtitleKey(isNodeDataSource))}
  >
    <section class="market-panel node-status">
      <div class="market-panel-heading">
        <div><span class="eyebrow-muted">{t('node.status')}</span>
          <h2>{nodeSyncing ? t('network.nodeSyncing') : node.online ? t('node.online') : t('node.offline')}</h2></div>
        <span class="mono-value">{t('node.nextDigest', { blocks: remainingBlocks })}</span>
      </div>
      <div class="fee-row">
        <span>{t('common.bitcoinBlockHeight')}</span>
        <strong>#{snapshot.height.toLocaleString(locale)}</strong>
      </div>
      <div class="fee-row"><span>{t('node.statusRoot')}</span>
        <CopyableSensitiveIdentifier value={node.statusRoot} t={t} /></div>
      {snapshot.nodeMetricsAvailable !== false && <p>{t('node.rootAgreement', {
        matching: node.matchingNodes,
        total: node.networkNodes,
      })}</p>}
    </section>
    {snapshot.nodeMetricsAvailable !== false && <section class="referral-metrics">
      <Metric label={t('node.stake')} value={`${stakeZsat} / ${minimumStakeZsat} ZSAT`} />
      <Metric label={t('node.earned')} value={`${formatSats(node.earnedSats, locale)} sats`} />
      <Metric label={t('node.trades')} value={String(node.trades)} />
      {snapshot.observerNodeCount !== null && <Metric label={t('glossary.observerNode')}
        value={snapshot.observerNodeCount.toLocaleString(locale)} />}
      {/* h9: the opening threshold reads as what the market needs, never as a second count of nodes. */}
      <Metric label={t('glossary.stakedNode')} value={t('statusPage.nodesWithThreshold', {
        count: snapshot.stakedNodeCount.toLocaleString(locale),
        threshold: openingGate.nodeThreshold.toLocaleString(locale),
      })} />
    </section>}
    {stage === 'premarket' && <section class="market-panel">
      <PremarketGate snapshot={snapshot} t={t} locale={locale} />
    </section>}
    {snapshot.nodeMetricsAvailable !== false && <section class="market-panel">
      <h2>{t('node.revenue')}</h2>
      <ul>
        <li>{t('node.revenueWithReferrer')}</li>
        <li>{t('node.revenueWithoutReferrer')}</li>
        <li>{t('node.buyerFee', { amount: formatSats(BUYER_FIXED_FEE_SATS, locale) })}</li>
      </ul>
    </section>}
    {node.signatureRecords.length > 0 && <section class="market-panel">
      <h2>{t('node.signatureRecords')}</h2>
      {node.signatureRecords.map((record) => <div class="fee-row" key={record.height}>
        <span>#{record.height.toLocaleString()} · {record.statusRoot}</span>
        <strong>{t('node.signedBy', { count: record.nodeCount })}</strong>
      </div>)}
    </section>}
    {snapshot.nodeMetricsAvailable !== false && <section class="market-panel node-run">
      <h2>{t('node.runTitle')}</h2>
      <p><LineTailText text={t('node.runBody')} locale={locale} /></p>
      {!(isNodeDataSource && activeStake) && <button class="button" disabled>{t('node.unstake')}</button>}
      <p>{t(stakeReached ? 'node.unstakeReason' : 'node.stakeRequired', {
        minimum: minimumStakeZsat,
      })}</p>
    </section>}
    {activeStake && <NodeStakeStatus t={t} unstakeDelay={unstakeDelay} count={ownStakeCount} amount={ownStakeZsat}
      elapsed={openingGate.elapsedWarmupBlocks} required={marketParameters(ACTIVE_NETWORK).marketWarmupBlocks}
      progress={currentUnstakeStatus
        ? currentUnstakeStatus.message === 'node.unstaked' ? t('node.unstaked')
          : t('node.unstaking', { height: currentUnstakeStatus.height })
        : t('node.unstakeNotRequested')} />}
    {isNodeDataSource && walletAddress && <FindStakeByTxid t={t} onFind={findByTxid} />}
    {isNodeDataSource && <section class="market-panel node-run node-action-card">
      {activeStake ? <details><summary>{t('node.addStake')}</summary>
        {stakeFields}</details> : <><h2>{t('node.stake')}</h2>{stakeFields}</>}
    </section>}
    {showUnstakeCard(activeStake) && !currentUnstakeStatus
      && <section class="market-panel node-run node-action-card">
      <details onToggle={(event) => setUnstakeDetailsOpen(event.currentTarget.open)}>
        <summary>{t('node.unstake')} <small>{t('node.unstakeExitOnly')}</small></summary>
        <p class="node-action-intro">{unstakeDelay
          ? t('node.unstakeHelp', unstakeDelay) : t('node.unstakeHelpGeneric')}</p>
        <div class="node-command"><code>{unstakeCommand}</code>
          <CopyTextButton value={unstakeCommand} t={t} /></div>
        <div class="node-field">
          <label class="field-label" for="unstake-signature">{t('node.unstakeSignature')}</label>
          <input class="text-field mono" id="unstake-signature" value={unstakeSignature}
            onInput={(event) => setUnstakeSignature(event.currentTarget.value)} />
          {unstakeCliErrorCode(unstakeSignature) && <p role="alert">
            {t(`node.unstakeCli.${unstakeCliErrorCode(unstakeSignature)}`)}
          </p>}
          {unstakeSignature.trim() && !unstakeCliErrorCode(unstakeSignature) && !signatureValid
            && <p role="alert">{t('node.unstakeSignatureInvalid')}</p>}
        </div>
        <button class="button button-primary button-wide" disabled={!signatureValid || !onTransaction} onClick={() => {
          const normalizedSignature = normalizeUnstakeSignature(unstakeSignature);
          onTransaction?.({ kind: 'unstake', outputs: unstakeReturnOutputs(activeStake, t),
            unstakeStakeTxid: activeStake.stakeTxid,
            unstakeSignature: normalizedSignature, networkFeeSats: null, burnSats: 0n });
        }}>{t('node.unstake')}</button>
      </details>
    </section>}
  </PageFrame>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div class="metric"><span>{label}</span><strong>{value}</strong></div>;
}
